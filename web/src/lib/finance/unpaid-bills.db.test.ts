import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDashboardData } from "@/lib/dashboard";
import { addDays, dateKey } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { getAccounts } from "@/lib/finance/accounts";
import { getBudget } from "@/lib/finance/budgets";
import { buildForecast, buildReconciliation } from "@/lib/finance/cashflow";

const today = new Date("2026-02-10T00:00:00.000Z");
const inDays = (days: number) => addDays(today, days);
const key = (days: number) => dateKey(inDays(days));
const onDay = (days: number) => vi.setSystemTime(new Date(`${key(days)}T08:00:00.000Z`));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-10T08:00:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

function createAccount(name: string, type = "cheque", openingBalanceMinor = 1_000_000n) {
  return prisma.account.create({ data: { name, type, currency: "ZAR", openingBalanceMinor } });
}

function pay(accountId: number, days: number, amountMinor: number, description: string) {
  return prisma.transaction.create({
    data: {
      accountId,
      occurredOn: inDays(days),
      description,
      amountMinor: BigInt(-amountMinor),
      direction: "debit",
      type: "expense",
    },
  });
}

type BillFields = Partial<{ frequency: string; dayOfMonth: number; transferToAccountId: number }>;

/** A R500 bill due in `days`, and after that a year apart unless told otherwise. */
function createBill(accountId: number, days: number, fields: BillFields = {}) {
  return prisma.recurringPayment.create({
    data: {
      name: "Northwind Internet",
      accountId,
      amountMinor: 50_000n,
      frequency: "annually",
      startDate: inDays(days),
      nextDueDate: inDays(days),
      ...fields,
    },
  });
}

/** A card owing R3 000 that asks for R400 at least, or R2 000 for its statement. */
async function createCard(days: number, paymentStrategy: string, name = "Blue card") {
  const card = await createAccount(name, "credit_card", -300_000n);
  await prisma.creditCardDetail.create({
    data: {
      accountId: card.id,
      creditLimitMinor: 5_000_000n,
      minimumPaymentMinor: 40_000n,
      statementBalanceMinor: 200_000n,
      paymentStrategy,
      nextPaymentDueDate: inDays(days),
      paymentDueDay: inDays(days).getUTCDate(),
    },
  });
  return card;
}

/** Money from an account to a card, with both sides in. */
async function payCard(fromId: number, cardId: number, days: number, amountMinor: number) {
  const sides = [[fromId, -amountMinor, "debit"], [cardId, amountMinor, "credit"]] as const;
  const [paid] = await Promise.all(
    sides.map(([accountId, amount, direction]) =>
      prisma.transaction.create({
        data: {
          accountId,
          occurredOn: inDays(days),
          description: "Banking app",
          amountMinor: BigInt(amount),
          direction,
          type: "transfer",
        },
      })),
  );
  return paid;
}

const forecastOn = (day: number, to = 20) => buildForecast(inDays(day), inDays(to));

/** The projected balance on day 20, as it is worked out on each of these days. */
async function endsOn(days: number[], each: (day: number) => Promise<unknown> = async () => {}) {
  const ends: unknown[] = [];
  for (const day of days) {
    onDay(day);
    await each(day);
    ends.push((await forecastOn(day)).ending_main_minor);
  }
  return ends;
}

describe("a bill that is due and has not been paid", () => {
  it("comes off the projected balance on its due date", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 0);

    const [account] = await getAccounts({ activeOnly: true, type: null });
    const forecast = await forecastOn(0);

    expect(forecast.events).toMatchObject([{ date: key(0), title: "Northwind Internet", amount_minor: -50_000 }]);
    expect(forecast.events[0].due_on).toBeUndefined();
    expect(forecast.starting_main_minor).toBe(account.balance_minor);
    expect(forecast.daily[0]).toMatchObject({ main_balance_minor: 950_000, outflow_minor: 50_000 });
    expect(forecast.ending_main_minor).toBe(950_000);
  });

  it("stays in for a week, listed today with the day it was due, and then drops out", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 0);

    expect(await endsOn([-1, 0, 1, 4, 7, 8])).toEqual([950_000, 950_000, 950_000, 950_000, 950_000, 1_000_000]);

    onDay(7);
    expect((await forecastOn(7)).events).toMatchObject([
      { date: key(7), due_on: key(0), title: "Northwind Internet", status: "scheduled" },
    ]);
    onDay(8);
    expect((await forecastOn(8)).events).toEqual([]);
  });

  it.each([
    ["on its due date", 0],
    ["late", 3],
    ["from another account", 3],
  ])("comes off once when it is paid %s", async (which, paidOn) => {
    const cheque = await createAccount("Cheque");
    const other = which === "from another account" ? await createAccount("Second cheque", "cheque", 0n) : cheque;
    await createBill(cheque.id, 0);

    const ends = await endsOn([-1, 0, 2, 3, 4, 7, 8], async (day) => {
      if (day === paidOn) await pay(other.id, paidOn, 50_000, "Northwind");
    });

    expect(ends).toEqual(Array(7).fill(950_000));
  });

  it.each([
    ["weekly", 3],
    ["fortnightly", 5],
  ])("drops out sooner when it is %s", async (frequency, days) => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 0, { frequency });
    const lateOn = async (day: number) => {
      onDay(day);
      return (await forecastOn(day)).events.filter((event) => event.due_on === key(0)).length;
    };

    expect([await lateOn(days), await lateOn(days + 1)]).toEqual([1, 0]);
  });

  it("does not bring back older ones that were never ticked off", async () => {
    const cheque = await createAccount("Cheque");
    await prisma.recurringPayment.create({
      data: {
        name: "Northwind Internet",
        accountId: cheque.id,
        amountMinor: 50_000n,
        frequency: "monthly",
        dayOfMonth: 8,
        startDate: new Date("2025-10-08T00:00:00.000Z"),
        nextDueDate: new Date("2025-10-08T00:00:00.000Z"),
      },
    });

    expect((await forecastOn(0)).events).toMatchObject([{ date: key(0), due_on: key(-2) }]);
  });

  it.each(["paid", "skipped"])("drops out when it is marked %s", async (status) => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -2);
    const [event] = (await forecastOn(0)).events;

    await prisma.recurringOccurrence.update({ where: { id: Number(event.reference_id) }, data: { status } });

    expect(await forecastOn(0)).toMatchObject({ events: [], ending_main_minor: 1_000_000 });
  });

  it("includes a one-off commitment", async () => {
    const cheque = await createAccount("Cheque");
    const { id } = await prisma.commitment.create({
      data: { description: "School trip", accountId: cheque.id, amountMinor: 80_000n, dueDate: inDays(-3) },
    });

    expect(await forecastOn(0)).toMatchObject({
      events: [{ date: key(0), due_on: key(-3), title: "School trip", reference_id: id, status: "unpaid" }],
      ending_main_minor: 920_000,
    });
  });

  it("moves a late transfer into the account it goes to", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings", 0n);
    await createBill(cheque.id, -1, { transferToAccountId: savings.id });

    expect((await forecastOn(0)).daily[0]).toMatchObject({ main_balance_minor: 950_000, liquid_balance_minor: 1_000_000 });
  });

  it("adds to what the card owes when it is charged to one", async () => {
    await createAccount("Cheque");
    const card = await createAccount("Blue card", "credit_card", -120_000n);
    await prisma.creditCardDetail.create({
      data: {
        accountId: card.id,
        creditLimitMinor: 5_000_000n,
        paymentStrategy: "full_balance",
        nextPaymentDueDate: inDays(10),
        paymentDueDay: inDays(10).getUTCDate(),
      },
    });
    await createBill(card.id, -1);

    expect((await forecastOn(0)).events.map((event) => [event.date, event.title, event.amount_minor])).toEqual([
      [key(0), "Northwind Internet", -50_000],
      [key(10), "Credit card payoff", -170_000],
    ]);
  });

  it("shows once, on the day entered, when you enter a payment for later", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -2);
    await pay(cheque.id, 1, 50_000, "Northwind");

    const { events } = await forecastOn(0);

    expect(events).toMatchObject([{ date: key(1), title: "Northwind Internet" }]);
    expect(events[0].due_on).toBeUndefined();
  });

  it("is not listed again as a guess from past payments", async () => {
    const cheque = await createAccount("Cheque");
    for (const days of [-95, -64, -33]) await pay(cheque.id, days, 50_000, "Northwind");
    await createBill(cheque.id, -2, { frequency: "monthly", dayOfMonth: 8 });

    expect((await forecastOn(0)).events).toMatchObject([{ kind: "recurring", due_on: key(-2) }]);
  });

  it.each(["paid", "skipped"])("is not replaced by a guess once it is marked %s", async (status) => {
    const cheque = await createAccount("Cheque");
    for (const days of [-95, -64, -33]) await pay(cheque.id, days, 50_000, "Northwind");
    await createBill(cheque.id, -2, { frequency: "monthly", dayOfMonth: 8 });
    const [event] = (await forecastOn(0)).events;

    await prisma.recurringOccurrence.update({ where: { id: Number(event.reference_id) }, data: { status } });

    expect((await forecastOn(0)).events).toEqual([]);
  });

  it("is not replaced by a guess once it drops out", async () => {
    const cheque = await createAccount("Cheque");
    for (const days of [-101, -70, -39]) await pay(cheque.id, days, 50_000, "Northwind");
    await createBill(cheque.id, -8, { frequency: "monthly", dayOfMonth: 2 });

    expect((await forecastOn(0, 15)).events).toEqual([]);
  });
});

describe("a card payment that is due and has not been paid", () => {
  it.each([
    ["the minimum", "minimum", 0, 40_000],
    ["the statement amount", "statement", 0, 200_000],
    ["everything owed", "full_balance", 0, 300_000],
    // Last due on 10 January, so the next is worked out for 10 February.
    ["the usual amount", "minimum", -31, 200_000],
  ])("stays in for a week when the card pays %s", async (_which, strategy, due, amount) => {
    await createAccount("Cheque");
    await createCard(due, strategy);

    expect(await endsOn([-1, 0, 1, 4, 7, 8])).toEqual([...Array(5).fill(1_000_000 - amount), 1_000_000]);

    onDay(0);
    const [account] = await getAccounts({ activeOnly: true, type: "cheque" });
    const dueToday = await forecastOn(0);
    expect(dueToday.starting_main_minor).toBe(account.balance_minor);
    expect(dueToday.daily[0].outflow_minor).toBe(amount);
    expect(dueToday.events[0].due_on).toBeUndefined();

    onDay(7);
    expect((await forecastOn(7)).events).toMatchObject([
      { date: key(7), due_on: key(0), kind: "credit_card", amount_minor: -amount, to_account_name: "Blue card" },
    ]);
  });

  it.each([
    ["on its due date", 0],
    ["late", 3],
    ["from savings", 3],
  ])("comes off once when it is paid %s", async (which, paidOn) => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Savings", "savings");
    const card = await createCard(0, "minimum");
    const fromId = which === "from savings" ? savings.id : cheque.id;

    const events: unknown[] = [];
    for (const day of [2, 3, 4, 7, 8]) {
      onDay(day);
      if (day === Math.max(2, paidOn)) await payCard(fromId, card.id, paidOn, 40_000);
      events.push((await forecastOn(day)).events.length);
    }

    expect(events).toEqual(paidOn === 0 ? [0, 0, 0, 0, 0] : [1, 0, 0, 0, 0]);
    expect((await forecastOn(8)).ending_main_minor).toBe(which === "from savings" ? 1_000_000 : 960_000);
  });

  it("is covered by a larger payment made late", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(0, "minimum");

    const ends = await endsOn([0, 2, 3, 4], async (day) => {
      if (day === 3) await payCard(cheque.id, card.id, 3, 200_000);
    });

    expect(ends).toEqual([960_000, 960_000, 800_000, 800_000]);
  });

  it.each([
    ["minimum", 40_000],
    ["statement", 200_000],
    ["full_balance", 300_000],
  ])("only needs the rest after part payments of the %s, and clears when they add up", async (strategy, asked) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(0, strategy);

    const ends = await endsOn([-3, -2, 0, 1, 2, 3, 8], async (day) => {
      if (day === -2 || day === 2) await payCard(cheque.id, card.id, day, asked / 2);
      if (day === 1) {
        expect((await forecastOn(1)).events).toMatchObject([{ due_on: key(0), amount_minor: -asked / 2 }]);
      }
    });

    expect(ends).toEqual(Array(7).fill(1_000_000 - asked));
    expect((await forecastOn(8)).events).toEqual([]);
  });

  it("leaves what is bought on the card after the due date for the next payment", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-2, "full_balance");
    await pay(card.id, -2, 90_000, "Hotel");
    await pay(card.id, -1, 110_000, "Plane ticket");

    expect((await forecastOn(0)).events).toMatchObject([{ due_on: key(-2), amount_minor: -300_000 }]);

    await payCard(cheque.id, card.id, 0, 300_000);

    expect(await forecastOn(0)).toMatchObject({ events: [], ending_main_minor: 700_000 });
  });

  it("does not add a bill charged to the card this week to a payment that was due before", async () => {
    await createAccount("Cheque");
    const card = await createCard(-3, "full_balance");
    await createBill(card.id, -1);

    expect((await forecastOn(0)).events).toMatchObject([
      { title: "Credit card payoff", amount_minor: -300_000 },
      { title: "Northwind Internet", due_on: key(-1) },
    ]);
  });

  it.each([
    ["the amount asked for", 40_000, [[key(1), -40_000]]],
    ["more than was asked", 200_000, [[key(1), -200_000]]],
    ["part of it", 25_000, [[key(0), -15_000], [key(1), -25_000]]],
  ])("counts once when you enter %s for tomorrow", async (_which, amount, expected) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-2, "minimum");
    await payCard(cheque.id, card.id, 1, amount);

    expect((await forecastOn(0)).events.map((event) => [event.date, event.amount_minor])).toEqual(expected);
  });

  it("is not covered by a refund, a purchase or a payment to another card", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-3, "minimum");
    const green = await createAccount("Green card", "credit_card", -300_000n);
    await payCard(cheque.id, green.id, -1, 200_000);
    await pay(card.id, -1, 90_000, "Hotel");
    await pay(cheque.id, -1, 39_000, "Card purchase 1234");
    await prisma.transaction.create({
      data: {
        accountId: card.id,
        occurredOn: inDays(-1),
        description: "Sofa refund",
        amountMinor: 80_000n,
        direction: "credit",
        type: "income",
      },
    });

    expect((await forecastOn(0)).events).toMatchObject([{ due_on: key(-3), amount_minor: -40_000 }]);
  });

  it("is covered by a planned transfer to the card, once that has gone out", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-2, "minimum");
    await createBill(cheque.id, -1, { transferToAccountId: card.id });
    await payCard(cheque.id, card.id, -1, 50_000);

    expect(await forecastOn(0)).toMatchObject({ events: [], ending_main_minor: 950_000 });
  });

  it("leaves the forecast once you set the card's next due date", async () => {
    await createAccount("Cheque");
    const card = await createCard(-3, "minimum");
    await prisma.creditCardDetail.update({
      where: { accountId: card.id },
      data: { nextPaymentDueDate: new Date("2026-03-07T00:00:00.000Z") },
    });

    expect((await forecastOn(0)).events).toEqual([]);
  });
});

describe("the screens that read late bills", () => {
  it("keeps it on the dashboard's coming up list, with the day it was due", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -2);

    const { upcoming, kpis } = await getDashboardData(today);

    expect(upcoming).toMatchObject([{ title: "Northwind Internet", daysUntil: 0, dueOn: inDays(-2) }]);
    expect(kpis.committedUpcomingMinor).toBe(50_000n);
    expect(kpis.projected30dMainMinor).toBe(950_000);
  });

  it("sets it aside in the budget, also once the month has turned", async () => {
    const cheque = await createAccount("Cheque");
    const category = await prisma.category.create({ data: { name: "Home", slug: "home", type: "expense" } });
    for (const [name, start, end] of [["February", "2026-02-01", "2026-02-28"], ["March", "2026-03-01", "2026-03-31"]]) {
      await prisma.budget.create({
        data: {
          name,
          periodStart: new Date(`${start}T00:00:00.000Z`),
          periodEnd: new Date(`${end}T00:00:00.000Z`),
          lines: { create: { categoryId: category.id, plannedMinor: 500_000n } },
        },
      });
    }
    // Due on 27 February.
    await createBill(cheque.id, 17);

    const aside: unknown[] = [];
    for (const day of [17, 18, 19, 24, 25]) {
      onDay(day);
      aside.push((await getBudget(inDays(day)))?.committed_minor);
    }

    expect(aside).toEqual([50_000, 50_000, 50_000, 50_000, 0]);
  });

  it("is waited for on its own day in forecast accuracy, and today when the range starts after it", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -3);
    const itemsFor = async (from: number, to: number) =>
      (await buildReconciliation(inDays(from), inDays(to))).items.map((item) => [item.date, item.status]);

    expect(await itemsFor(-5, 10)).toEqual([[key(-3), "pending"]]);
    expect(await itemsFor(-5, -1)).toEqual([[key(-3), "pending"]]);
    expect(await itemsFor(0, 10)).toEqual([[key(0), "pending"]]);
  });

  it("reminds you of it once, by the day it was due", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -2);
    const { GET } = await import("@/app/api/v1/reminders/route");
    const reminders = async () =>
      ((await (await GET(new NextRequest("http://localhost/api/v1/reminders"))).json()) as { data: { title: string; due_at: string }[] }).data;

    expect(await reminders()).toMatchObject([{ due_at: `${key(-2)}T12:00:00.000Z` }]);

    const [event] = (await forecastOn(0)).events;
    await prisma.reminder.create({
      data: {
        title: "Internet",
        dueAt: new Date(`${key(-2)}T08:00:00.000Z`),
        remindableType: "recurring_occurrence",
        remindableId: Number(event.reference_id),
      },
    });

    expect(await reminders()).toHaveLength(1);
  });

  it("shows a late card payment on each of them too, without reserving it in the budget", async () => {
    await createAccount("Cheque");
    await createCard(-2, "minimum");
    const { GET } = await import("@/app/api/v1/reminders/route");

    const { upcoming, kpis } = await getDashboardData(today);
    const response = await GET(new NextRequest("http://localhost/api/v1/reminders"));
    const { data } = (await response.json()) as { data: { title: string; due_at: string }[] };

    // Next month's payment of the usual R2 000 is within the 30 days as well.
    expect(upcoming).toMatchObject([
      { title: "Credit card payment due", daysUntil: 0, dueOn: inDays(-2), amountMinor: 40_000n },
      { status: "estimated", daysUntil: 26, dueOn: null, amountMinor: 200_000n },
    ]);
    expect(kpis.projected30dMainMinor).toBe(760_000);
    // The purchases behind a card payment are the spending, so it is not counted again.
    expect(kpis.committedUpcomingMinor).toBe(0n);
    expect(data[0]).toMatchObject({
      title: "Credit card payment due 2 days ago: Credit card payment due",
      due_at: `${key(-2)}T12:00:00.000Z`,
    });
  });

  it.each([
    ["never paid", 0, [["pending", 40_000, null]]],
    ["paid on the day", 0, [["matched", 40_000, 40_000]]],
    ["paid late, with more than was asked", 2, [["matched", 40_000, 200_000]]],
  ])("shows a card payment %s in forecast accuracy", async (which, paidOn, expected) => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(-4, "minimum");
    if (which !== "never paid") await payCard(cheque.id, card.id, paidOn - 4, paidOn === 0 ? 40_000 : 200_000);

    for (const to of [-1, 10]) {
      const { items } = await buildReconciliation(inDays(-6), inDays(to));
      expect(items.map((item) => [item.status, item.forecast_minor, item.actual_minor])).toEqual(expected);
    }
  });
});
