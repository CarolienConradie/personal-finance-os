import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDashboardData } from "@/lib/dashboard";
import { prisma } from "@/lib/db";
import { addDays, dateKey } from "@/lib/dates";
import { getAccounts } from "@/lib/finance/accounts";
import { getBudget } from "@/lib/finance/budgets";
import { buildForecast, buildReconciliation } from "@/lib/finance/cashflow";

// A Tuesday in a month with no public holidays, so paydays stay where they are put.
const today = new Date("2026-02-10T00:00:00.000Z");
const inDays = (days: number) => addDays(today, days);
const key = (days: number) => dateKey(inDays(days));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-10T08:00:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

function createAccount(name: string, type = "cheque", openingBalanceMinor = 1_000_000n, isActive = true) {
  return prisma.account.create({
    data: { name, type, currency: "ZAR", openingBalanceMinor, isActive },
  });
}

type EntryFields = Partial<{
  type: string;
  status: string;
  deletedAt: Date;
  categoryId: number;
  excludeFromBudget: boolean;
}>;

function enter(accountId: number, days: number, amountMinor: number, description: string, fields: EntryFields = {}) {
  return prisma.transaction.create({
    data: {
      accountId,
      occurredOn: inDays(days),
      description,
      amountMinor: BigInt(amountMinor),
      direction: amountMinor < 0 ? "debit" : "credit",
      type: amountMinor < 0 ? "expense" : "income",
      ...fields,
    },
  });
}

type BillFields = Partial<{ frequency: string; transferToAccountId: number }>;

/** A bill due in `days`, and after that a year apart unless told otherwise. */
function createBill(accountId: number, days: number, amountMinor: number, name: string, fields: BillFields = {}) {
  return prisma.recurringPayment.create({
    data: {
      name,
      accountId,
      amountMinor: BigInt(amountMinor),
      frequency: "annually",
      startDate: inDays(days),
      nextDueDate: inDays(days),
      ...fields,
    },
  });
}

async function createSalary(accountId: number, days: number, amountMinor: number) {
  const category = await prisma.category.create({
    data: { name: "Salary", slug: "income.salary", type: "income" },
  });
  return prisma.incomeSource.create({
    data: {
      name: "Acme salary",
      accountId,
      categoryId: category.id,
      netAmountMinor: BigInt(amountMinor),
      frequency: "annually",
      startDate: inDays(days),
      nextExpectedDate: inDays(days),
    },
  });
}

async function createCard(days: number, owedMinor: number, paymentStrategy = "full_balance", minimumPaymentMinor = 0) {
  const card = await createAccount("Blue card", "credit_card", BigInt(-owedMinor));
  await prisma.creditCardDetail.create({
    data: {
      accountId: card.id,
      creditLimitMinor: 5_000_000n,
      minimumPaymentMinor: BigInt(minimumPaymentMinor),
      paymentStrategy,
      nextPaymentDueDate: inDays(days),
      paymentDueDay: inDays(days).getUTCDate(),
    },
  });
  return card;
}

const forecastFor = (days: number) => buildForecast(today, inDays(days));

async function eventsFor(days: number) {
  const { events } = await forecastFor(days);
  return events.map((event) => [event.date, event.title, event.amount_minor]);
}

async function mainBalanceOn(days: number) {
  return (await forecastFor(days)).daily.at(-1)?.main_balance_minor;
}

describe("a transaction entered for a later date", () => {
  it("is listed on its day and comes off the balance from then on", async () => {
    const cheque = await createAccount("Cheque");
    await enter(cheque.id, 7, -50_000, "Plumber");

    const forecast = await forecastFor(14);

    expect(forecast.events).toMatchObject([
      { date: key(7), title: "Plumber", kind: "transaction", amount_minor: -50_000, account_name: "Cheque", confirmed: true },
    ]);
    const main = Object.fromEntries(forecast.daily.map((day) => [day.date, day.main_balance_minor]));
    expect([main[key(6)], main[key(7)], main[key(14)]]).toEqual([1_000_000, 950_000, 950_000]);
    expect(forecast.committed_outflows_minor).toBe(50_000);
  });

  it("leaves the starting balance the same as the Accounts page", async () => {
    const cheque = await createAccount("Cheque");
    await enter(cheque.id, 0, -20_000, "Grocer", { status: "pending" });
    await enter(cheque.id, 1, -50_000, "Plumber");

    const [account] = await getAccounts({ activeOnly: true, type: null });
    const forecast = await forecastFor(5);

    expect(account.balance_minor).toBe(980_000);
    expect(forecast.starting_main_minor).toBe(account.balance_minor);
    expect(forecast.ending_main_minor).toBe(930_000);
  });

  it("adds money coming in", async () => {
    const cheque = await createAccount("Cheque");
    await enter(cheque.id, 3, 30_000, "Sold the bike");

    const forecast = await forecastFor(5);

    expect(forecast.events).toMatchObject([{ date: key(3), kind: "income", amount_minor: 30_000 }]);
    expect(forecast.expected_income_minor).toBe(30_000);
    expect(forecast.ending_main_minor).toBe(1_030_000);
  });

  it("counts when pending, and not when deleted, cancelled, past the range or on a closed account", async () => {
    const cheque = await createAccount("Cheque");
    const closed = await createAccount("Closed", "cheque", 0n, false);
    await enter(cheque.id, 2, -10_000, "Pending", { status: "pending" });
    await enter(cheque.id, 2, -20_000, "Deleted", { deletedAt: today });
    await enter(cheque.id, 2, -30_000, "Cancelled", { status: "cancelled" });
    await enter(cheque.id, 6, -40_000, "Past the range");
    await enter(closed.id, 2, -50_000, "Closed account");

    expect(await eventsFor(5)).toEqual([[key(2), "Pending", -10_000]]);
  });
});

describe("a transaction that is the same payment as a planned one", () => {
  it("shows a bill once, with the date and amount entered", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 10, 50_000, "Northwind Internet");
    await enter(cheque.id, 8, -52_000, "NORTHWIND DEBIT");

    const forecast = await forecastFor(20);

    expect(forecast.events).toMatchObject([
      { date: key(8), title: "Northwind Internet", kind: "recurring", amount_minor: -52_000 },
    ]);
    expect(forecast.ending_main_minor).toBe(948_000);
  });

  it("shows a one-off commitment once", async () => {
    const cheque = await createAccount("Cheque");
    await prisma.commitment.create({
      data: { description: "School trip", accountId: cheque.id, amountMinor: 80_000n, dueDate: inDays(5) },
    });
    await enter(cheque.id, 6, -80_000, "Trip");

    expect(await eventsFor(20)).toEqual([[key(6), "School trip", -80_000]]);
  });

  it("recognises a short word, but not one inside another word", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 10, 55_000, "Gym membership");
    await createBill(cheque.id, 12, 90_000, "Car wash");
    await enter(cheque.id, 9, -57_500, "Gym");
    await enter(cheque.id, 12, -95_000, "Birthday card");

    expect(await eventsFor(20)).toEqual([
      [key(9), "Gym membership", -57_500],
      [key(12), "Birthday card", -95_000],
      [key(12), "Car wash", -90_000],
    ]);
  });

  it("goes by the exact amount when the names differ", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 10, 50_000, "Northwind Internet");
    await enter(cheque.id, 10, -50_000, "Wifi");

    expect(await eventsFor(20)).toEqual([[key(10), "Northwind Internet", -50_000]]);
  });

  it.each([
    ["the name and the amount both differ", 10, -52_000, "Wifi", "cheque"],
    ["the amount is more than a fifth out", 10, -61_000, "Northwind", "cheque"],
    ["it is more than seven days away", 2, -50_000, "Northwind", "cheque"],
    ["it is on another account", 10, -50_000, "Northwind", "other"],
    ["the money comes in", 10, 50_000, "Northwind", "cheque"],
  ])("keeps both when %s", async (_reason, days, amount, description, where) => {
    const cheque = await createAccount("Cheque");
    const other = await createAccount("Other", "cash");
    await createBill(cheque.id, 10, 50_000, "Northwind Internet");
    await enter(where === "other" ? other.id : cheque.id, days, amount, description);

    expect(await eventsFor(20)).toHaveLength(2);
  });

  it("stands for one bill only, the nearest", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 1, 40_000, "Cleaner", { frequency: "weekly" });
    await enter(cheque.id, 7, -40_000, "Cleaner");

    expect(await eventsFor(16)).toEqual([
      [key(1), "Cleaner", -40_000],
      [key(7), "Cleaner", -40_000],
      [key(15), "Cleaner", -40_000],
    ]);
  });

  it("gives the same answer wherever the range ends", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 1, 40_000, "Cleaner", { frequency: "weekly" });
    await enter(cheque.id, 7, -40_000, "Cleaner");

    expect(await eventsFor(7)).toEqual([
      [key(1), "Cleaner", -40_000],
      [key(7), "Cleaner", -40_000],
    ]);
  });

  it("moves a bill out of the range when it is entered for after it", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(cheque.id, 8, -50_000, "Northwind");

    expect(await eventsFor(6)).toEqual([]);
  });

  it("does not stand for the next bill when it already paid the last one", async () => {
    const cheque = await createAccount("Cheque");
    const bill = await createBill(cheque.id, 9, 40_000, "Cleaner", { frequency: "weekly" });
    const paid = await enter(cheque.id, 3, -40_000, "Cleaner");
    await prisma.recurringOccurrence.create({
      data: {
        recurringPaymentId: bill.id,
        dueDate: inDays(2),
        amountMinor: 40_000n,
        status: "paid",
        transactionId: paid.id,
      },
    });

    expect(await eventsFor(10)).toEqual([
      [key(3), "Cleaner", -40_000],
      [key(9), "Cleaner", -40_000],
    ]);
  });

  it("shows a payment worked out from past ones once", async () => {
    const cheque = await createAccount("Cheque");
    for (const days of [-88, -57, -26]) await enter(cheque.id, days, -9_900, "STREAMCO");
    expect(await eventsFor(10)).toEqual([[key(5), "Streamco", -9_900]]);

    await enter(cheque.id, 6, -10_500, "Streamco");

    expect(await eventsFor(10)).toEqual([[key(6), "Streamco", -10_500]]);
  });

  it("keeps a payment worked out from past ones when the same shop gives money back", async () => {
    const cheque = await createAccount("Cheque");
    for (const days of [-88, -57, -26]) await enter(cheque.id, days, -9_900, "STREAMCO");
    await enter(cheque.id, 4, 9_900, "Streamco refund");

    expect(await eventsFor(10)).toHaveLength(2);
  });
});

describe("pay entered for a later date", () => {
  it.each([
    ["due within the week", 6, 5],
    ["due weeks away", 20, 18],
  ])("shows once when %s, and is not marked received", async (_when, due, entered) => {
    const cheque = await createAccount("Cheque");
    await createSalary(cheque.id, due, 2_000_000);
    await enter(cheque.id, entered, 2_100_000, "Pay");

    const forecast = await forecastFor(25);

    expect(forecast.events).toMatchObject([
      { date: key(entered), title: "Acme salary expected", kind: "income", amount_minor: 2_100_000 },
    ]);
    expect(forecast.ending_main_minor).toBe(3_100_000);
    expect(await prisma.incomeOccurrence.findMany({ select: { status: true, transactionId: true } })).toEqual([
      { status: "expected", transactionId: null },
    ]);
  });

  it("moves payday with it", async () => {
    const cheque = await createAccount("Cheque");
    await createSalary(cheque.id, 6, 2_000_000);
    await enter(cheque.id, 5, 2_000_000, "Pay");

    expect(dateKey((await getDashboardData(today)).payday.date)).toBe(key(5));
  });

  it("leaves payday alone when it is not a salary", async () => {
    const cheque = await createAccount("Cheque");
    await enter(cheque.id, 2, 30_000, "Sold the bike");

    expect(dateKey((await getDashboardData(today)).payday.date)).toBe("2026-02-25");
  });
});

describe("money moved between your own accounts on a later date", () => {
  it("shows as one transfer and changes both balances", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await enter(savings.id, 4, 100_000, "From cheque");
    await enter(cheque.id, 4, -100_000, "To savings");

    const forecast = await forecastFor(5);

    expect(forecast.events).toMatchObject([
      {
        date: key(4),
        title: "To savings",
        kind: "transfer",
        amount_minor: -100_000,
        account_name: "Cheque",
        to_account_name: "Savings",
      },
    ]);
    expect(forecast.expected_income_minor).toBe(0);
    expect(forecast.daily.at(-1)).toMatchObject({ main_balance_minor: 900_000, liquid_balance_minor: 1_000_000 });
  });

  it("shows two lines when the days differ", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await enter(cheque.id, 3, -100_000, "To savings");
    await enter(savings.id, 4, 100_000, "From cheque");

    expect(await eventsFor(5)).toEqual([
      [key(3), "To savings", -100_000],
      [key(4), "From cheque", 100_000],
    ]);
  });

  it.each([
    ["both sides are", [true, true]],
    ["only the money out is", [true, false]],
    ["only the money in is", [false, true]],
  ])("shows a planned transfer once when %s entered", async (_which, [out, into]) => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createBill(cheque.id, 6, 100_000, "Rainy day", { transferToAccountId: savings.id });
    if (out) await enter(cheque.id, 5, -100_000, "To savings");
    if (into) await enter(savings.id, 5, 100_000, "From cheque");

    const forecast = await forecastFor(10);

    expect(forecast.events).toMatchObject([
      { date: key(5), title: "Rainy day", kind: "transfer", amount_minor: -100_000, to_account_name: "Savings" },
    ]);
    expect(forecast.daily.at(-1)).toMatchObject({ main_balance_minor: 900_000, liquid_balance_minor: 1_000_000 });
  });
});

describe("a credit card and a later date", () => {
  it("lists a charge on its day and adds it to the payment, not the main balance", async () => {
    await createAccount("Cheque");
    const card = await createCard(10, 120_000);
    await enter(card.id, 4, -30_000, "Plane ticket");

    expect(await eventsFor(15)).toEqual([
      [key(4), "Plane ticket", -30_000],
      [key(10), "Credit card payoff", -150_000],
    ]);
    expect(await mainBalanceOn(9)).toBe(1_000_000);
    expect(await mainBalanceOn(10)).toBe(850_000);
  });

  it.each([
    ["both sides are", [true, true]],
    ["only the money out is", [true, false]],
    ["only the money in is", [false, true]],
  ])("shows the card payment once when %s entered", async (_which, [out, into]) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(10, 120_000);
    if (out) await enter(cheque.id, 8, -120_000, "Blue card");
    if (into) await enter(card.id, 8, 120_000, "Payment received");

    const forecast = await forecastFor(15);

    expect(forecast.events).toMatchObject([
      { date: key(8), title: "Credit card payoff", amount_minor: -120_000, to_account_name: "Blue card" },
    ]);
    expect(forecast.ending_main_minor).toBe(880_000);
  });

  it("shows a minimum payment once", async () => {
    const cheque = await createAccount("Cheque");
    await createCard(10, 500_000, "minimum", 25_000);
    await enter(cheque.id, 9, -25_000, "Card");

    expect(await eventsFor(15)).toEqual([[key(9), "Credit card payment due", -25_000]]);
  });

  it("takes a part payment off what is left to pay", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(10, 120_000);
    await enter(cheque.id, 5, -50_000, "Part payment");
    await enter(card.id, 5, 50_000, "Part payment");

    const forecast = await forecastFor(15);

    expect(forecast.events).toMatchObject([
      { date: key(5), title: "Part payment", kind: "credit_card", amount_minor: -50_000, to_account_name: "Blue card" },
      { date: key(10), title: "Credit card payoff", amount_minor: -70_000 },
    ]);
    expect(forecast.ending_main_minor).toBe(880_000);
    // The charges behind a card payment are the spending, so it is not counted again.
    expect(forecast.committed_outflows_minor).toBe(0);
  });

  it.each([
    ["the only card", 1, [[key(5), "Banking app", -50_000], [key(10), "Credit card payoff", -70_000]]],
    ["one of two cards, which could be either", 2, [[key(5), "Banking app", -50_000], [key(10), "Credit card payoff", -120_000]]],
  ])("takes a payment marked as a card payment off %s", async (_which, cards, expected) => {
    const cheque = await createAccount("Cheque");
    await createCard(10, 120_000);
    if (cards === 2) await createAccount("Green card", "credit_card", 0n);
    const category = await prisma.category.create({
      data: { name: "Credit card payments", slug: "financial.credit_card_payment", type: "transfer" },
    });
    await enter(cheque.id, 5, -50_000, "Banking app", { categoryId: category.id });

    expect(await eventsFor(15)).toEqual(expected);
  });

  it("adds each charge to the first payment after it, and no other", async () => {
    await createAccount("Cheque");
    const card = await createCard(10, 120_000, "full_balance", 25_000);
    const cardPayments = async () =>
      (await forecastFor(45)).events
        .filter((event) => event.kind === "credit_card")
        .map((event) => [event.date, event.amount_minor]);
    expect(await cardPayments()).toEqual([[key(10), -120_000], [key(38), -25_000]]);

    await enter(card.id, 4, -30_000, "Plane ticket");
    expect(await cardPayments()).toEqual([[key(10), -150_000], [key(38), -25_000]]);

    await enter(card.id, 20, -40_000, "Hotel");
    expect(await cardPayments()).toEqual([[key(10), -150_000], [key(38), -65_000]]);
  });

  it("pays one charge once on a card that owes nothing", async () => {
    await createAccount("Cheque");
    const card = await createCard(10, 0, "full_balance", 25_000);
    await enter(card.id, 4, -10_000, "Plane ticket");

    expect(await eventsFor(45)).toEqual([
      [key(4), "Plane ticket", -10_000],
      [key(10), "Credit card payoff", -10_000],
    ]);
  });

  it("plans no payment while the card stays in credit", async () => {
    await createAccount("Cheque");
    const card = await createCard(10, -100_000);
    await enter(card.id, 4, -30_000, "Plane ticket");

    expect(await eventsFor(15)).toEqual([[key(4), "Plane ticket", -30_000]]);
  });
});

describe("entering every planned payment exactly as planned", () => {
  it("leaves the forecast as it was", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createCard(10, 500_000, "minimum", 25_000);
    await createSalary(cheque.id, 15, 2_000_000);
    await createBill(cheque.id, 3, 40_000, "Cleaner", { frequency: "weekly" });
    await createBill(cheque.id, 6, 100_000, "Rainy day", { transferToAccountId: savings.id });
    for (const days of [-88, -57, -26]) await enter(cheque.id, days, -9_900, "STREAMCO");
    const before = await forecastFor(45);
    expect(new Set(before.events.map((event) => event.kind))).toEqual(
      new Set(["recurring", "transfer", "credit_card", "income", "detected"]),
    );

    for (const event of before.events) {
      const days = Math.round((Date.parse(event.date) - today.getTime()) / 86_400_000);
      await enter(cheque.id, days, event.amount_minor, event.title);
    }
    const after = await forecastFor(45);

    expect(after.daily).toEqual(before.daily);
    expect(after.events.map((event) => [event.date, event.title, event.amount_minor])).toEqual(
      before.events.map((event) => [event.date, event.title, event.amount_minor]),
    );
  });
});

describe("the screens that read the forecast", () => {
  async function createBudget() {
    const category = await prisma.category.create({ data: { name: "Home", slug: "home", type: "expense" } });
    await prisma.budget.create({
      data: {
        periodStart: new Date("2026-02-01T00:00:00.000Z"),
        periodEnd: new Date("2026-02-28T00:00:00.000Z"),
        name: "February",
        lines: { create: { categoryId: category.id, plannedMinor: 500_000n } },
      },
    });
  }

  it("sets a later payment aside in the budget, even after a purchase just like it", async () => {
    const cheque = await createAccount("Cheque");
    await createBudget();
    await enter(cheque.id, -1, -50_000, "Plumber");
    await enter(cheque.id, 5, -50_000, "Plumber");

    expect(await getBudget(today)).toMatchObject({ actual_minor: 50_000, committed_minor: 50_000 });
  });

  it("does not set aside a transfer left out of the budget", async () => {
    const cheque = await createAccount("Cheque");
    await createBudget();
    await enter(cheque.id, 5, -50_000, "Holiday fund", { type: "transfer", excludeFromBudget: true });

    expect(await getBudget(today)).toMatchObject({ committed_minor: 0 });
  });

  it("keeps a later payment waiting in forecast accuracy until its day", async () => {
    const cheque = await createAccount("Cheque");
    await enter(cheque.id, -1, -50_000, "Plumber");
    await enter(cheque.id, 5, -50_000, "Plumber");

    const { items } = await buildReconciliation(inDays(-5), inDays(10));

    expect(items.map((item) => [item.date, item.status, item.actual_minor])).toEqual([
      [key(-1), "unexpected", 50_000],
      [key(5), "pending", null],
    ]);
  });
});
