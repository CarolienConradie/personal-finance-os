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

async function createCard(
  days: number,
  owedMinor: number,
  paymentStrategy = "full_balance",
  minimumPaymentMinor = 0,
  statementBalanceMinor = 0,
) {
  const card = await createAccount("Blue card", "credit_card", BigInt(-owedMinor));
  await prisma.creditCardDetail.create({
    data: {
      accountId: card.id,
      creditLimitMinor: 5_000_000n,
      minimumPaymentMinor: BigInt(minimumPaymentMinor),
      statementBalanceMinor: BigInt(statementBalanceMinor),
      paymentStrategy,
      nextPaymentDueDate: inDays(days),
      paymentDueDay: inDays(days).getUTCDate(),
    },
  });
  return card;
}

/** A payment from the main account to the card, with both sides in. */
async function payCard(chequeId: number, cardId: number, days: number, amountMinor: number) {
  const paid = await enter(chequeId, days, -amountMinor, "Banking app", { type: "transfer" });
  await enter(cardId, days, amountMinor, "Payment received", { type: "transfer" });
  return paid;
}

/**
 * A card owing `owedMinor` that was last bought on a month ago, and that has been paid
 * R2 000 a month. Due in `days`, and on the same day of the month from then on.
 */
async function createUsedCard(
  days: number,
  owedMinor: number,
  strategy = "full_balance",
  { bought = -30, paidAs = "Credit card repayment", statement = 0 } = {},
) {
  const card = await createCard(days, owedMinor, strategy, 0, statement);
  const { id: categoryId } = await prisma.category.create({
    data: { name: "Credit card payments", slug: "financial.credit_card_payment", type: "transfer" },
  });
  for (const [paidOn, boughtOn, shop] of [[-83, bought - 60, "Florist"], [-52, bought - 30, "Garage"], [-21, bought, "Bookshop"]] as const) {
    await enter(card.id, boughtOn, -200_000, shop);
    await enter(card.id, paidOn, 200_000, paidAs, { type: "transfer", categoryId });
  }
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
    ["it is on another account under another name", 10, -50_000, "Wifi", "other"],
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

  it.each([
    ["is in use, on top of the usual amount", -20, 25_000],
    ["is not used any more", -90, 0],
  ])("adds each charge to the first payment after it, and no other, when the card %s", async (_which, bought, usual) => {
    await createAccount("Cheque");
    const card = await createCard(10, 0, "full_balance", 25_000);
    await enter(card.id, bought, -120_000, "Fridge");
    const cardPayments = async () =>
      (await forecastFor(45)).events
        .filter((event) => event.kind === "credit_card")
        .map((event) => [event.date, event.amount_minor]);
    const next = (amount: number) => (amount > 0 ? [[key(38), -amount]] : []);
    expect(await cardPayments()).toEqual([[key(10), -120_000], ...next(usual)]);

    await enter(card.id, 4, -30_000, "Plane ticket");
    expect(await cardPayments()).toEqual([[key(10), -150_000], ...next(usual)]);

    await enter(card.id, 20, -40_000, "Hotel");
    expect(await cardPayments()).toEqual([[key(10), -150_000], ...next(usual + 40_000)]);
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

describe("the screens that read the forecast", () => {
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

    const { items, summary } = await buildReconciliation(inDays(-5), inDays(10));

    expect(items.map((item) => [item.date, item.status, item.actual_minor])).toEqual([[key(5), "pending", null]]);
    expect(summary.everyday_spend_minor).toBe(50_000);
  });
});

/** Moves the clock, so `today` is that many days on for everything that asks. */
const onDay = (days: number) => vi.setSystemTime(new Date(`${key(days)}T08:00:00.000Z`));

describe("a bill paid before its due date", () => {
  it("comes off once, from the day before the payment to the day after the bill", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 2, 50_000, "Northwind Internet");
    await enter(cheque.id, 0, -50_000, "Northwind");

    const ends: Record<number, unknown> = {};
    for (const day of [-1, 0, 1, 2, 3]) {
      onDay(day);
      ends[day] = (await buildForecast(inDays(day), inDays(10))).ending_main_minor;
    }

    expect(ends).toEqual({ [-1]: 950_000, 0: 950_000, 1: 950_000, 2: 950_000, 3: 950_000 });
  });

  it("is left out of the list, and stays yours to mark paid", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    const paid = await enter(cheque.id, -2, -52_000, "NORTHWIND DEBIT");

    const [account] = await getAccounts({ activeOnly: true, type: null });
    const forecast = await forecastFor(10);

    expect(forecast.events).toEqual([]);
    expect(forecast.already_paid).toMatchObject([
      { date: key(5), title: "Northwind Internet", amount_minor: -50_000, transaction_id: paid.id },
    ]);
    expect(forecast.committed_outflows_minor).toBe(0);
    expect(forecast.starting_main_minor).toBe(account.balance_minor);
    expect(forecast.ending_main_minor).toBe(948_000);
    expect(await prisma.recurringOccurrence.findMany({ select: { status: true, transactionId: true } })).toEqual([
      { status: "scheduled", transactionId: null },
    ]);
  });

  it("comes back when the payment is deleted", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    const paid = await enter(cheque.id, -2, -50_000, "Northwind");
    expect(await eventsFor(10)).toEqual([]);

    await prisma.transaction.update({ where: { id: paid.id }, data: { deletedAt: today } });

    expect(await eventsFor(10)).toEqual([[key(5), "Northwind Internet", -50_000]]);
  });

  it("covers a one-off commitment", async () => {
    const cheque = await createAccount("Cheque");
    await prisma.commitment.create({
      data: { description: "School trip", accountId: cheque.id, amountMinor: 80_000n, dueDate: inDays(5) },
    });
    await enter(cheque.id, 0, -80_000, "Trip", { status: "pending" });

    expect(await eventsFor(20)).toEqual([]);
  });

  it.each([
    ["the name and the amount both differ", -2, -52_000, "Wifi", "cheque"],
    ["the amount is more than a fifth out", -2, -61_000, "Northwind", "cheque"],
    ["it is more than seven days early", -3, -50_000, "Northwind", "cheque"],
    ["it is on another account under another name", -2, -50_000, "Wifi", "other"],
    ["the money comes in", -2, 50_000, "Northwind", "cheque"],
  ])("stays in when %s", async (_reason, days, amount, description, where) => {
    const cheque = await createAccount("Cheque");
    const other = await createAccount("Other", "cash");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(where === "other" ? other.id : cheque.id, days, amount, description);

    expect(await eventsFor(10)).toEqual([[key(5), "Northwind Internet", -50_000]]);
  });

  it("does not let the guess from past payments take its place", async () => {
    const cheque = await createAccount("Cheque");
    for (const days of [-88, -57, -26]) await enter(cheque.id, days, -9_900, "STREAMCO");
    await createBill(cheque.id, 5, 9_900, "Streamco");
    await enter(cheque.id, 0, -9_900, "Card purchase 1234");

    expect(await eventsFor(10)).toEqual([]);
  });

  it("adds to what a card owes once when it is charged to the card", async () => {
    await createAccount("Cheque");
    const card = await createCard(10, 120_000);
    await createBill(card.id, 5, 30_000, "Northwind Internet");
    expect(await eventsFor(15)).toEqual([
      [key(5), "Northwind Internet", -30_000],
      [key(10), "Credit card payoff", -150_000],
    ]);

    await enter(card.id, 0, -30_000, "Northwind");

    expect(await eventsFor(15)).toEqual([[key(10), "Credit card payoff", -150_000]]);
  });
});

describe("one payment made before several bills are due", () => {
  it("clears the next weekly bill and leaves the one after", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -6, 40_000, "Cleaner", { frequency: "weekly" });
    await enter(cheque.id, -6, -40_000, "Cleaner");
    await enter(cheque.id, 0, -40_000, "Cleaner");

    expect(await eventsFor(10)).toEqual([[key(8), "Cleaner", -40_000]]);
  });

  describe("for last week's bill", () => {
    const nextWeek = [[key(4), "Cleaner", -40_000]];

    it("leaves next week's alone when last week's is still unpaid", async () => {
      const cheque = await createAccount("Cheque");
      await createBill(cheque.id, -3, 40_000, "Cleaner", { frequency: "weekly" });
      await enter(cheque.id, -2, -40_000, "Cleaner");

      expect(await eventsFor(10)).toEqual(nextWeek);
    });

    it("leaves next week's alone when last week's is marked paid without it", async () => {
      const cheque = await createAccount("Cheque");
      const bill = await createBill(cheque.id, 4, 40_000, "Cleaner", { frequency: "weekly" });
      await prisma.recurringOccurrence.create({
        data: { recurringPaymentId: bill.id, dueDate: inDays(-3), amountMinor: 40_000n, status: "paid" },
      });
      await enter(cheque.id, -2, -40_000, "Cleaner");

      expect(await eventsFor(10)).toEqual(nextWeek);
    });

    it("leaves next week's alone when the bill was only added since", async () => {
      const cheque = await createAccount("Cheque");
      await createBill(cheque.id, 4, 40_000, "Cleaner", { frequency: "weekly" });
      await enter(cheque.id, -3, -40_000, "Cleaner");

      expect(await eventsFor(10)).toEqual(nextWeek);
    });

    it("leaves next week's alone when it is already linked to last week's", async () => {
      const cheque = await createAccount("Cheque");
      const bill = await createBill(cheque.id, 4, 40_000, "Cleaner", { frequency: "weekly" });
      const paid = await enter(cheque.id, 0, -40_000, "Cleaner");
      await prisma.recurringOccurrence.create({
        data: {
          recurringPaymentId: bill.id,
          dueDate: inDays(-3),
          amountMinor: 40_000n,
          status: "paid",
          transactionId: paid.id,
        },
      });

      expect(await eventsFor(10)).toEqual(nextWeek);
    });

    it("clears next week's when last week's was skipped", async () => {
      const cheque = await createAccount("Cheque");
      const bill = await createBill(cheque.id, 4, 40_000, "Cleaner", { frequency: "weekly" });
      await prisma.recurringOccurrence.create({
        data: { recurringPaymentId: bill.id, dueDate: inDays(-3), amountMinor: 40_000n, status: "skipped" },
      });
      await enter(cheque.id, 0, -40_000, "Cleaner");

      expect(await eventsFor(10)).toEqual([]);
    });
  });

  it("clears the bill it names when two are for the same amount", async () => {
    const cheque = await createAccount("Cheque");
    await createBudget();
    await createBill(cheque.id, 5, 50_000, "Holiday fund");
    await createBill(cheque.id, 5, 50_000, "Rainy day");
    await enter(cheque.id, 0, -50_000, "Rainy day");

    expect(await eventsFor(10)).toEqual([[key(5), "Holiday fund", -50_000]]);
    expect(await getBudget(today)).toMatchObject({ committed_minor: 50_000 });
  });

  it("leaves a payment entered for later to the next bill", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 2, 40_000, "Cleaner", { frequency: "weekly" });
    await enter(cheque.id, 0, -40_000, "Cleaner");
    await enter(cheque.id, 8, -45_000, "Cleaner");

    expect(await eventsFor(10)).toEqual([[key(8), "Cleaner", -45_000]]);
  });
});

describe("a planned transfer made before its day", () => {
  it.each([
    ["both sides are in", 0],
    ["the money arrived a day later", -1],
    ["the money has not arrived yet", null],
  ])("comes off the main balance once when %s", async (_which, sent) => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createBill(cheque.id, 4, 100_000, "Rainy day", { transferToAccountId: savings.id });
    await enter(cheque.id, sent ?? 0, -100_000, "To savings");
    if (sent !== null) await enter(savings.id, 0, 100_000, "From cheque");

    const forecast = await forecastFor(10);

    expect(forecast.events).toEqual([]);
    expect(forecast.ending_main_minor).toBe(900_000);
  });

  it("does not count the money arriving as next week's", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createBill(cheque.id, -2, 100_000, "Rainy day", { frequency: "weekly", transferToAccountId: savings.id });
    await enter(cheque.id, -2, -100_000, "To savings");
    await enter(savings.id, 0, 100_000, "From cheque");

    expect(await eventsFor(10)).toEqual([[key(5), "Rainy day", -100_000]]);
  });

  it("stays in when only the other account shows it", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createBill(cheque.id, 4, 100_000, "Rainy day", { transferToAccountId: savings.id });
    await enter(savings.id, 0, 100_000, "From cheque");

    expect(await mainBalanceOn(10)).toBe(900_000);
  });
});

describe("a card payment made before its due date", () => {
  const strategies = [
    ["the minimum", "minimum", 40_000],
    ["the statement amount", "statement", 200_000],
    ["everything owed", "full_balance", 300_000],
  ] as const;

  it.each(strategies)("comes off once when the card pays %s", async (_which, strategy, amount) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, strategy, 40_000, 200_000);
    expect(await mainBalanceOn(10)).toBe(1_000_000 - amount);

    const paid = await enter(cheque.id, -1, -amount, "Banking app", { type: "transfer" });
    const withoutCard = await forecastFor(10);
    await enter(card.id, 0, amount, "Payment received", { type: "transfer" });
    const withCard = await forecastFor(10);

    for (const forecast of [withoutCard, withCard]) {
      expect(forecast.events).toEqual([]);
      expect(forecast.already_paid).toMatchObject([
        { date: key(4), kind: "credit_card", amount_minor: -amount, transaction_id: paid.id },
      ]);
      expect(forecast.ending_main_minor).toBe(1_000_000 - amount);
    }
  });

  it("covers the usual payment in a later month", async () => {
    const cheque = await createAccount("Cheque");
    // Last due on 14 January, so the next is worked out for 14 February.
    const card = await createCard(-27, 300_000, "minimum", 40_000);
    expect(await eventsFor(10)).toEqual([[key(4), "Credit card repayment (recent median)", -40_000]]);

    await enter(cheque.id, 0, -40_000, "Banking app", { type: "transfer" });
    await enter(card.id, 0, 40_000, "Payment received", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([]);
    expect(await mainBalanceOn(10)).toBe(960_000);
  });

  it("still plans the rest after a part payment", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000);
    await enter(cheque.id, 0, -100_000, "Banking app", { type: "transfer" });
    await enter(card.id, 0, 100_000, "Payment received", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payoff", -200_000]]);
  });

  it("clears the card it went to, not another", async () => {
    const cheque = await createAccount("Cheque");
    const blue = await createCard(4, 300_000, "minimum", 40_000);
    const green = await createAccount("Green card", "credit_card", -300_000n);
    await prisma.creditCardDetail.create({
      data: {
        accountId: green.id,
        creditLimitMinor: 5_000_000n,
        minimumPaymentMinor: 40_000n,
        paymentStrategy: "minimum",
        nextPaymentDueDate: inDays(4),
        paymentDueDay: inDays(4).getUTCDate(),
      },
    });
    await enter(cheque.id, 0, -40_000, "Banking app", { type: "transfer" });
    await enter(green.id, 0, 40_000, "Payment received", { type: "transfer" });

    const { events } = await forecastFor(10);

    expect(events).toMatchObject([{ date: key(4), amount_minor: -40_000, to_account_id: blue.id }]);
  });
});

describe("a card payment for more than the card asks for", () => {
  it.each([
    ["minimum", 40_000, 200_000],
    ["statement", 200_000, 250_000],
  ])("covers the %s when it goes out early", async (strategy, asked, amount) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, strategy, 40_000, 200_000);
    const paid = await payCard(cheque.id, card.id, 0, amount);

    const forecast = await forecastFor(10);

    expect(forecast.events).toEqual([]);
    expect(forecast.already_paid).toMatchObject([
      { date: key(4), kind: "credit_card", amount_minor: -asked, transaction_id: paid.id },
    ]);
    expect(forecast.ending_main_minor).toBe(1_000_000 - amount);
  });

  it("shows once, as entered, when it is still to go out", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(10, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 8, 200_000);

    expect(await eventsFor(15)).toEqual([[key(8), "Credit card payment due", -200_000]]);
  });

  it("leaves the projected balance alone as its day comes and goes", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 2, 200_000);

    const ends: unknown[] = [];
    for (const day of [0, 1, 2, 3, 4, 5]) {
      onDay(day);
      ends.push((await buildForecast(inDays(day), inDays(10))).ending_main_minor);
    }

    expect(ends).toEqual(Array(6).fill(800_000));
  });

  it("covers the usual payment in a later month", async () => {
    const cheque = await createAccount("Cheque");
    // Last due on 14 January, so the next is worked out for 14 February.
    const card = await createCard(-27, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 0, 200_000);

    expect(await eventsFor(10)).toEqual([]);
  });

  it("counts before the card shows it, when it is marked as a card payment", async () => {
    const cheque = await createAccount("Cheque");
    await createCard(4, 300_000, "minimum", 40_000);
    const category = await prisma.category.create({
      data: { name: "Credit card payments", slug: "financial.credit_card_payment", type: "transfer" },
    });
    await enter(cheque.id, 0, -200_000, "Banking app", { type: "transfer", categoryId: category.id });

    expect(await eventsFor(10)).toEqual([]);
  });

  it("leaves the minimum in when nothing says the money went to the card", async () => {
    const cheque = await createAccount("Cheque");
    await createCard(4, 300_000, "minimum", 40_000);
    await enter(cheque.id, 0, -200_000, "Card purchase 1234");

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payment due", -40_000]]);
  });

  it("leaves the minimum in when a shop gives money back to the card", async () => {
    await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await enter(card.id, 2, 200_000, "Sofa refund");

    expect(await eventsFor(10)).toEqual([
      [key(2), "Sofa refund", 200_000],
      [key(4), "Credit card payment due", -40_000],
    ]);
    expect(await mainBalanceOn(10)).toBe(960_000);
  });

  it("leaves another card's minimum in", async () => {
    const cheque = await createAccount("Cheque");
    await createCard(4, 300_000, "minimum", 40_000);
    const green = await createAccount("Green card", "credit_card", -300_000n);
    await payCard(cheque.id, green.id, 0, 200_000);

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payment due", -40_000]]);
  });

  it("leaves the minimum in when it only goes out after the due date", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 6, 200_000);

    expect(await eventsFor(10)).toEqual([
      [key(4), "Credit card payment due", -40_000],
      [key(6), "Banking app", -200_000],
    ]);
  });

  it("gives way to a payment of the minimum itself", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    const minimum = await payCard(cheque.id, card.id, -2, 40_000);
    await payCard(cheque.id, card.id, 0, 200_000);

    expect((await forecastFor(10)).already_paid).toMatchObject([{ transaction_id: minimum.id }]);
  });

  it("shows as matched in forecast accuracy, without adding to the variable-spend buffer", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 0, 200_000);

    const { items, summary } = await buildReconciliation(inDays(-5), inDays(10));

    expect(items).toMatchObject([{ status: "matched", forecast_minor: 40_000, actual_minor: 200_000 }]);
    expect(summary.variable_spend_buffer_minor).toBe(0);
  });
});

describe("a card payment made in parts, in forecast accuracy", () => {
  const due = "Credit card payment due";
  const partPaid = "Credit card payment due · part paid";
  /** The statement asks for R2 500 in `days`. */
  async function payInParts(days: number, parts: Array<readonly [day: number, amount: number]>, from: number) {
    const cheque = await createAccount("Cheque");
    const card = await createCard(days, 900_000, "statement", 0, 250_000);
    for (const [day, amount] of parts) await payCard(cheque.id, card.id, day, amount);
    const { items, summary } = await buildReconciliation(inDays(from), inDays(10));
    return {
      items: items.map((item) => [item.label, item.status, item.forecast_minor, item.actual_minor, item.actual_description]),
      summary,
    };
  }

  it("is one payment for all of them once it is paid", async () => {
    const { items, summary } = await payInParts(1, [[-5, 100_000], [-3, 90_000], [0, 60_000]], -8);

    expect(items).toEqual([[due, "matched", 250_000, 250_000, "3 payments"]]);
    expect(summary).toMatchObject({
      matched_events: 1, everyday_spend_minor: 0, outliers: 0, forecast_outflow_minor: 250_000, actual_outflow_minor: 250_000,
    });
  });

  it("is one payment too when the largest part is nearly all of it", async () => {
    const { items } = await payInParts(1, [[-3, 50_000], [0, 200_000]], -8);

    expect(items).toEqual([[due, "matched", 250_000, 250_000, "2 payments"]]);
  });

  it("shows what is paid as matched and waits for the rest", async () => {
    const { items, summary } = await payInParts(1, [[-5, 100_000], [-3, 90_000]], -8);

    expect(items).toEqual([
      [due, "pending", 60_000, null, null],
      [partPaid, "matched", 190_000, 190_000, "2 payments"],
    ]);
    expect(summary).toMatchObject({
      everyday_spend_minor: 0, forecast_outflow_minor: 190_000, actual_outflow_minor: 190_000, variance_minor: 0,
    });
  });

  it("counts the rest as missed when it is over a week late", async () => {
    const { items } = await payInParts(-10, [[-12, 100_000]], -15);

    expect(items).toEqual([
      [due, "missed", 150_000, null, null],
      [partPaid, "matched", 100_000, 100_000, "Banking app"],
    ]);
  });

  it.each([
    ["the largest", 160_000, 90_000],
    ["the smallest", 90_000, 160_000],
  ])("leaves out %s when it was paid before the range", async (_which, before, inRange) => {
    const { items } = await payInParts(1, [[-5, before], [0, inRange]], 0);

    expect(items).toEqual([[due, "matched", inRange, inRange, "Banking app"]]);
  });

  it.each([150_000, 200_000])("counts R%d entered for a later date once", async (later) => {
    const { items, summary } = await payInParts(3, [[-1, 250_000 - later], [2, later]], -8);

    expect(items.map(([, status, forecast, actual]) => [status, forecast, actual])).toEqual([
      ["pending", later, null],
      ["matched", 250_000 - later, 250_000 - later],
    ]);
    expect(summary).toMatchObject({ forecast_outflow_minor: 250_000 - later });
  });

  it("adds up everything paid when that is more than the card asked for", async () => {
    const { items } = await payInParts(1, [[-3, 30_000], [0, 400_000]], -8);

    expect(items).toEqual([[due, "matched", 250_000, 430_000, "2 payments"]]);
  });

  it.each([
    ["part", 100_000, [[due, "matched", 150_000, 150_000]]],
    ["all", 250_000, []],
  ])("leaves a planned transfer to the card that pays %s of it as a payment of its own", async (_which, topUp, rest) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(1, 900_000, "statement", 0, 250_000);
    await createBill(cheque.id, -2, topUp, "Card top up", { transferToAccountId: card.id });
    await payCard(cheque.id, card.id, -2, topUp);
    if (topUp < 250_000) await payCard(cheque.id, card.id, -1, 250_000 - topUp);

    const { items } = await buildReconciliation(inDays(-8), inDays(10));

    expect(items.map((item) => [item.label, item.status, item.forecast_minor, item.actual_minor])).toEqual([
      ["Card top up", "matched", topUp, topUp],
      ...rest,
    ]);
  });
});

/** Due on 14 February, and on 14 January before that, so money counts from 22 January. */
describe("a card payment made weeks before its due date", () => {
  it.each([
    ["the minimum", 4, "minimum", 40_000],
    ["the statement amount", 4, "statement", 200_000],
    ["the usual amount", -27, "minimum", 200_000],
  ])("counts from a week after the last due date when the card pays %s", async (_which, due, strategy, amount) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(due, 500_000, strategy, 40_000, 200_000);
    const early = await payCard(cheque.id, card.id, -19, amount);

    expect(await eventsFor(10)).toEqual([]);
    expect(await mainBalanceOn(10)).toBe(1_000_000 - amount);

    // A day before that it could still be a late one for January.
    await prisma.transaction.updateMany({
      where: { occurredOn: early.occurredOn },
      data: { occurredOn: inDays(-20) },
    });
    expect(await eventsFor(10)).toMatchObject([[key(4), expect.any(String), -amount]]);
  });

  it("does not turn up as overdue, and leaves next month's payment in", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, -15, 200_000);

    for (const day of [0, 3, 4, 5, 11, 12]) {
      onDay(day);
      expect((await buildForecast(inDays(day), inDays(35))).events, key(day)).toMatchObject([
        { date: "2026-03-14", status: "estimated", amount_minor: -40_000 },
      ]);
    }
  });

  it("adds up several of them", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "statement", 40_000, 200_000);
    await payCard(cheque.id, card.id, -18, 90_000);
    await payCard(cheque.id, card.id, -10, 30_000);
    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payment due", -80_000]]);

    await payCard(cheque.id, card.id, -1, 80_000);
    expect(await eventsFor(10)).toEqual([]);
  });

  it.each([
    [170_000, []],
    [150_000, [[key(4), "Credit card repayment (recent median)", -50_000]]],
  ])("is near enough to the usual amount within a fifth: R%d of R200000", async (amount, expected) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-27, 400_000, "minimum", 40_000, 200_000);
    await payCard(cheque.id, card.id, -15, amount);

    expect(await eventsFor(10)).toEqual(expected);
  });

  it("shows once when it is entered for a day weeks before the due date", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(20, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, 3, 40_000);

    expect(await eventsFor(25)).toEqual([[key(3), "Banking app", -40_000]]);
  });

  it.each([
    ["the saved due date", 4],
    ["the next one, once that has passed", -27],
  ])("leaves what was bought since in on a card paid in full, on %s", async (_which, due) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(due, 300_000, "full_balance", 40_000);
    await payCard(cheque.id, card.id, -15, 300_000);
    await enter(card.id, -5, -50_000, "Plane ticket");

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payoff", -50_000]]);
  });

  it("only counts when the money is known to go to that card", async () => {
    const cheque = await createAccount("Cheque");
    await createCard(4, 300_000, "minimum", 40_000);
    const green = await createAccount("Green card", "credit_card", -300_000n);
    await payCard(cheque.id, green.id, -15, 200_000);
    await enter(cheque.id, -14, -40_000, "Banking app", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payment due", -40_000]]);
  });

  it("shows as matched in forecast accuracy", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-2, 300_000, "minimum", 40_000);
    await payCard(cheque.id, card.id, -20, 40_000);

    const { items } = await buildReconciliation(inDays(-25), inDays(10));

    expect(items).toMatchObject([{ status: "matched", date: key(-2), forecast_minor: 40_000, actual_minor: 40_000 }]);
  });

  it("is not replaced by a guess from the payments before it", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    for (const days of [-108, -77, -46, -15]) {
      await enter(cheque.id, days, -40_000, "Credit card payment");
      await enter(card.id, days, 40_000, "Payment received", { type: "transfer" });
    }

    expect(await eventsFor(20)).toEqual([]);
  });
});

describe("a card payment in the months after this one", () => {
  it.each(["Credit card repayment", "CREDIT PAYMENT", "credit payment"])(
    "is the usual amount when the bank words past ones as %s",
    async (paidAs) => {
      await createAccount("Cheque");
      await createUsedCard(4, 900_000, "minimum", { paidAs, statement: 620_000 });

      expect((await eventsFor(40)).at(-1)).toEqual(["2026-03-14", "Credit card repayment (recent median)", -200_000]);
    },
  );

  it("stays the same from before this month's is paid until a week before its own day", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createUsedCard(4, 300_000);

    for (const day of [0, 3, 4, 5, 11, 12, 24]) {
      onDay(day);
      if (day === 4) await payCard(cheque.id, card.id, 4, 300_000);
      const { events, ending_main_minor: end } = await buildForecast(inDays(day), inDays(40));
      expect(events.at(-1), key(day)).toMatchObject({ date: "2026-03-14", status: "estimated", amount_minor: -200_000 });
      expect(end, key(day)).toBe(500_000);
    }
  });

  it.each([
    ["nothing", "minimum", 0, []],
    ["nothing", "full_balance", 0, []],
    ["less than usual", "minimum", 50_000, [["2026-03-14", -50_000]]],
    ["less than usual", "full_balance", 50_000, [["2026-03-14", -50_000]]],
    ["more than usual", "minimum", 350_000, [["2026-03-14", -200_000]]],
    ["more than usual", "full_balance", 350_000, [["2026-03-14", -350_000]]],
  ])("goes by what the card owes in the last week, when that is %s and it pays the %s", async (_which, strategy, owed, expected) => {
    await createAccount("Cheque");
    const card = await createUsedCard(4, 0, strategy);
    if (owed > 0) await enter(card.id, 20, -owed, "Hotel");
    onDay(25);

    const { events } = await buildForecast(inDays(25), inDays(40));

    expect(events.map((event) => [event.date, event.amount_minor])).toEqual(expected);
  });

  it("is only what is still owed when the card is not used any more", async () => {
    await createAccount("Cheque");
    await createCard(4, 100_000, "minimum", 40_000);

    expect((await eventsFor(80)).map(([date, , amount]) => [date, amount])).toEqual([
      [key(4), -40_000],
      ["2026-03-14", -40_000],
      ["2026-04-14", -20_000],
    ]);
  });

  it.each([
    ["was bought on more than two months ago", { bought: -63 }, null],
    ["has only been charged interest and fees since", { bought: -63 }, ["financial.credit_card_interest", "financial.bank_fees"]],
  ])("counts a card as not used when it %s", async (_which, fields, charges) => {
    await createAccount("Cheque");
    const card = await createUsedCard(4, 300_000, "full_balance", fields);
    for (const slug of charges ?? []) {
      const { id } = await prisma.category.create({ data: { name: slug, slug, type: "expense" } });
      await enter(card.id, -10, -5_000, slug, { categoryId: id });
    }

    expect(await eventsFor(40)).toEqual([[key(4), "Credit card payoff", -300_000 - 5_000 * (charges ?? []).length]]);
  });

  it.each(["minimum", "statement", "full_balance"])("comes back every month on a card that pays the %s", async (strategy) => {
    await createAccount("Cheque");
    await createUsedCard(4, 300_000, strategy, { statement: 100_000 });

    expect((await eventsFor(110)).slice(-3).map(([date, , amount]) => [date, amount])).toEqual([
      ["2026-03-14", -200_000],
      ["2026-04-14", -200_000],
      ["2026-05-14", -200_000],
    ]);
  });

  it.each([
    [50_000, [-150_000, -200_000, -200_000]],
    [250_000, [0, -150_000, -200_000]],
  ])("is less, once, by the R%d the card has in credit", async (credit, expected) => {
    await createAccount("Cheque");
    await createUsedCard(4, -credit);
    const dates = ["2026-03-14", "2026-04-14", "2026-05-14"];

    expect((await eventsFor(110)).map(([date, , amount]) => [date, amount]))
      .toEqual(dates.map((date, index) => [date, expected[index]]).filter(([, amount]) => amount !== 0));
  });

  it("adds a charge entered for a later month to that month's payment only", async () => {
    await createAccount("Cheque");
    const card = await createUsedCard(4, 300_000);
    // Between the payments of 14 March and 14 April.
    await enter(card.id, 45, -40_000, "Hotel");

    const { events } = await forecastFor(110);
    expect(events.filter((event) => event.kind === "credit_card").map((event) => event.amount_minor))
      .toEqual([-300_000, -200_000, -240_000, -200_000]);
  });

  it.each([
    ["minimum", -1, 200_000, []],
    ["full_balance", -1, 200_000, []],
    ["minimum", -1, 80_000, [["2026-02-28", -120_000]]],
    ["full_balance", -1, 80_000, [["2026-02-28", -120_000]]],
    ["minimum", 3, 80_000, [[key(3), -80_000], ["2026-02-28", -120_000]]],
    ["full_balance", 3, 80_000, [[key(3), -80_000], ["2026-02-28", -120_000]]],
  ])("asks a card that pays the %s for the rest once some is paid early", async (strategy, day, paid, expected) => {
    const cheque = await createAccount("Cheque");
    // Last due on 31 January, so money counts towards 28 February from 8 February.
    const card = await createUsedCard(-10, 200_000, strategy);
    const payments = async () => (await forecastFor(55)).events.map((event) => [event.date, event.amount_minor]);
    const march = ["2026-03-31", -200_000];
    expect(await payments()).toEqual([["2026-02-28", -200_000], march]);

    await payCard(cheque.id, card.id, day, paid);

    expect(await payments()).toEqual([...expected, march]);
  });

  it.each([
    ["before this month's is due", 2],
    ["on the day it is due", 4],
  ])("stays the same when part of this month's is entered for %s", async (_when, day) => {
    const cheque = await createAccount("Cheque");
    const card = await createUsedCard(4, 300_000);
    await payCard(cheque.id, card.id, day, 100_000);

    expect((await eventsFor(40)).at(-1)).toEqual(["2026-03-14", "Credit card repayment (recent median)", -200_000]);
    expect((await forecastFor(40)).ending_main_minor).toBe(500_000);
  });

  it("leaves out what a planned transfer to the card will have paid", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(10, 300_000);
    await createBill(cheque.id, 3, 100_000, "Card top up", { transferToAccountId: card.id });

    expect(await eventsFor(15)).toEqual([
      [key(3), "Card top up", -100_000],
      [key(10), "Credit card payoff", -200_000],
    ]);
  });
});

describe("a card payment once the saved due date has passed", () => {
  const payoff = "Credit card payoff";
  const usual = "Credit card repayment (recent median)";

  it("is for everything a card that pays in full owes, on the next due date", async () => {
    await createAccount("Cheque");
    await createUsedCard(-20, 710_000);

    expect(await eventsFor(45)).toEqual([["2026-02-21", payoff, -710_000], ["2026-03-21", usual, -200_000]]);
    expect((await forecastFor(15)).events).toMatchObject([{ status: "planned", confirmed: true, payment_strategy: "full_balance" }]);
  });

  it("is what it would be with the new date saved", async () => {
    await createAccount("Cheque");
    const card = await createUsedCard(-20, 710_000);
    const before = await eventsFor(80);

    await prisma.creditCardDetail.updateMany({
      where: { accountId: card.id },
      data: { nextPaymentDueDate: new Date("2026-02-21T00:00:00.000Z") },
    });

    expect(await eventsFor(80)).toEqual(before);
  });

  it("follows the payment day however many months ago the saved date was", async () => {
    await createAccount("Cheque");
    // Saved as 20 November.
    await createUsedCard(-82, 710_000);

    expect(await eventsFor(15)).toEqual([["2026-02-20", payoff, -710_000]]);
  });

  it("is the usual amount while that is more and the due date is over a week away", async () => {
    await createAccount("Cheque");
    await createUsedCard(-20, 50_000);
    expect(await eventsFor(15)).toEqual([["2026-02-21", usual, -200_000]]);

    onDay(4);
    const { events } = await buildForecast(inDays(4), inDays(15));
    expect(events.map((event) => [event.date, event.title, event.amount_minor]))
      .toEqual([["2026-02-21", payoff, -50_000]]);
  });

  it("is for what is owed on a card that has never been paid or is not in use", async () => {
    await createAccount("Cheque");
    await createCard(-20, 300_000);

    expect(await eventsFor(80)).toEqual([["2026-02-21", payoff, -300_000]]);
  });

  it.each(["minimum", "statement"])("is the usual amount on a card that pays the %s, not the old statement's", async (strategy) => {
    await createAccount("Cheque");
    await createUsedCard(-20, 710_000, strategy, { statement: 620_000 });

    expect(await eventsFor(45)).toEqual([["2026-02-21", usual, -200_000], ["2026-03-21", usual, -200_000]]);
  });

  it("stays listed for a week when it is missed, until it is paid", async () => {
    const cheque = await createAccount("Cheque");
    // Saved as 8 January, so the payment missed is the one of 8 February.
    const card = await createUsedCard(-33, 300_000);
    const payments = async () =>
      (await forecastFor(30)).events.map((event) => [event.date, event.due_on, event.title, event.amount_minor]);
    const march = ["2026-03-08", undefined, usual, -200_000];
    expect(await payments()).toEqual([[key(0), "2026-02-08", payoff, -300_000], march]);

    await payCard(cheque.id, card.id, 0, 300_000);

    expect(await payments()).toEqual([march]);
  });

  it("is only for what was bought since when the card was paid off early", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createUsedCard(-20, 300_000);
    await payCard(cheque.id, card.id, -1, 300_000);
    const march = ["2026-03-21", usual, -200_000];
    expect(await eventsFor(45)).toEqual([march]);

    await enter(card.id, 0, -30_000, "Shoes");

    expect(await eventsFor(45)).toEqual([["2026-02-21", payoff, -30_000], march]);
  });

  it("is left as an estimate in a month that is over", async () => {
    await createAccount("Cheque");
    await createUsedCard(-82, 710_000);

    const { events } = await buildForecast(inDays(-60), inDays(-10));

    expect(events.filter((event) => event.kind === "credit_card").map((event) => [event.date, event.title, event.amount_minor]))
      .toEqual([["2025-12-20", usual, -200_000], ["2026-01-20", usual, -200_000]]);
  });
});

describe("a payment from another account", () => {
  it("covers a bill paid early, when the name matches", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(20, 0);
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    const paid = await enter(card.id, 0, -52_000, "NORTHWIND DEBIT");

    const forecast = await forecastFor(25);

    expect(forecast.events.map((event) => [event.date, event.title, event.amount_minor])).toEqual([
      [key(20), "Credit card payoff", -52_000],
    ]);
    expect(forecast.already_paid).toMatchObject([{ date: key(5), title: "Northwind Internet", transaction_id: paid.id }]);
    expect(forecast.ending_main_minor).toBe(948_000);
  });

  it("shows a bill once, on the account and day entered", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(20, 0);
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(card.id, 3, -50_000, "Northwind");

    const forecast = await forecastFor(25);

    expect(forecast.events).toMatchObject([
      { date: key(3), title: "Northwind Internet", amount_minor: -50_000, account_name: "Blue card" },
      { date: key(20), title: "Credit card payoff", amount_minor: -50_000 },
    ]);
    expect(forecast.ending_main_minor).toBe(950_000);
  });

  it("takes a payment from the bill's own account first", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(20, 0);
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    const own = await enter(cheque.id, -2, -50_000, "Northwind");
    await enter(card.id, 4, -50_000, "Northwind");

    const forecast = await forecastFor(25);

    expect(forecast.already_paid).toMatchObject([{ transaction_id: own.id }]);
    expect(forecast.events.map((event) => event.title)).toEqual(["Northwind", "Credit card payoff"]);
  });

  it.each([
    ["both sides are in", true],
    ["only the money out is in", false],
  ])("does not cover a bill when money moved between your own accounts and %s", async (_which, both) => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 500_000n);
    await createBill(cheque.id, 5, 800_000, "Rent");
    await enter(savings.id, 0, -800_000, "Rent", { type: "transfer" });
    if (both) await enter(cheque.id, 0, 800_000, "Rent", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([[key(5), "Rent", -800_000]]);
  });

  it("covers a card's minimum paid from savings", async () => {
    await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 500_000n);
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await enter(savings.id, 0, -40_000, "Banking app", { type: "transfer" });
    await enter(card.id, 0, 40_000, "Payment received", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([]);
    expect(await mainBalanceOn(10)).toBe(1_000_000);
  });

  it("does not take a purchase on the card for its minimum", async () => {
    await createAccount("Cheque");
    const card = await createCard(4, 300_000, "minimum", 40_000);
    await enter(card.id, 0, -40_000, "Card purchase Grocer");

    expect(await eventsFor(10)).toEqual([[key(4), "Credit card payment due", -40_000]]);
  });

  it("covers a transfer that reaches the account planned", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    const market = await createAccount("Money market", "savings", 500_000n);
    await createBill(cheque.id, 4, 100_000, "Rainy day", { transferToAccountId: savings.id });
    await enter(market.id, 0, -100_000, "To savings", { type: "transfer" });
    await enter(savings.id, 0, 100_000, "From money market", { type: "transfer" });

    expect(await eventsFor(10)).toEqual([]);
    expect(await mainBalanceOn(10)).toBe(1_000_000);
  });

  it("lists a bill you always pay by card once, not again as a guess", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(20, 150_000);
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    for (const days of [-88, -57, -26]) await enter(card.id, days, -50_000, "NORTHWIND");

    expect((await forecastFor(25)).events.map((event) => event.title)).toEqual([
      "Northwind Internet",
      "Credit card payoff",
    ]);
  });
});

describe("the screens that read the forecast, once a bill is paid early", () => {
  it("drops it from what is coming up on the dashboard", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(cheque.id, 0, -50_000, "Northwind");

    expect((await getDashboardData(today)).upcoming).toEqual([]);
  });

  it("shows it as matched in forecast accuracy", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(cheque.id, 0, -52_000, "Northwind");

    const { items, summary } = await buildReconciliation(inDays(-5), inDays(10));

    expect(items).toMatchObject([
      { date: key(5), label: "Northwind Internet", status: "matched", forecast_minor: 50_000, actual_minor: 52_000 },
    ]);
    expect(summary).toMatchObject({ matched_events: 1, everyday_spend_minor: 0, pending_events: 0 });
  });

  it("does not wait for it in forecast accuracy when it was paid before the range", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 5, 50_000, "Northwind Internet");
    await enter(cheque.id, -2, -50_000, "Northwind");

    expect((await buildReconciliation(today, inDays(10))).items).toEqual([]);
  });

  it("sets nothing aside for it in the budget, before or after the month turns", async () => {
    const cheque = await createAccount("Cheque");
    await createBudget();
    // Due on 2 March, paid on 27 February.
    await createBill(cheque.id, 20, 50_000, "Northwind Internet");
    await enter(cheque.id, 17, -58_000, "Northwind");

    const aside: unknown[] = [];
    for (const day of [17, 19, 20, 21]) {
      onDay(day);
      aside.push((await getBudget(inDays(day)))?.committed_minor);
    }

    expect(aside).toEqual([0, 0, 0, 0]);
  });
});
