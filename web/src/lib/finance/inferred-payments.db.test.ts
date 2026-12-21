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

function createCheque() {
  return prisma.account.create({
    data: { name: "Cheque", type: "cheque", currency: "ZAR", openingBalanceMinor: 1_000_000n },
  });
}

function pay(accountId: number, day: Date, description = "STREAMCO", amountMinor = 10_000) {
  return prisma.transaction.create({
    data: {
      accountId,
      occurredOn: day,
      description,
      amountMinor: BigInt(-amountMinor),
      direction: "debit",
      type: "expense",
    },
  });
}

/** Three months of a payment on this day of the month, the last of them in January. */
async function payMonthly(accountId: number, dayOfMonth: number) {
  for (const month of ["2025-11", "2025-12", "2026-01"]) {
    await pay(accountId, new Date(`${month}-${String(dayOfMonth).padStart(2, "0")}T00:00:00.000Z`));
  }
}

const forecastFor = (days: number) => buildForecast(today, inDays(days));

async function datesFor(days: number) {
  return (await forecastFor(days)).events.map((event) => [event.date, event.kind]);
}

describe("a payment guessed from past ones that is due and has not been seen", () => {
  it.each([
    ["due today", 10],
    ["a few days late", 6],
  ])("comes off the projected balance when it is %s", async (_when, dayOfMonth) => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, dayOfMonth);

    const [account] = await getAccounts({ activeOnly: true, type: null });
    const forecast = await forecastFor(10);

    expect(forecast.events).toMatchObject([{ date: key(0), title: "Streamco", kind: "detected", amount_minor: -10_000 }]);
    expect(forecast.starting_main_minor).toBe(account.balance_minor);
    expect(forecast.starting_main_minor).toBe(970_000);
    expect(forecast.daily[0]).toMatchObject({ main_balance_minor: 960_000, outflow_minor: 10_000 });
    expect(forecast.ending_main_minor).toBe(960_000);
    expect((await getDashboardData(today)).kpis.projected30dMainMinor).toBe(960_000 - 10_000);
  });

  it("leaves the projected balance alone from the day before it is due until after it is paid late", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 10);

    const ends: unknown[] = [];
    for (const day of [-1, 0, 1, 2, 3, 4]) {
      onDay(day);
      if (day === 2) await pay(cheque.id, inDays(2));
      ends.push((await buildForecast(inDays(day), inDays(20))).ending_main_minor);
    }

    expect(ends).toEqual(Array(6).fill(960_000));
  });
});

describe("a payment guessed from past ones over a longer range", () => {
  it("repeats every month", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 15);

    const forecast = await forecastFor(90);

    expect(forecast.events.map((event) => [event.date, event.amount_minor])).toEqual([
      ["2026-02-15", -10_000],
      ["2026-03-15", -10_000],
      ["2026-04-15", -10_000],
    ]);
    expect(forecast.inferred_outflows_minor).toBe(30_000);
    expect(forecast.ending_main_minor).toBe(940_000);
    expect(new Set(forecast.events.map((event) => event.reference_id)).size).toBe(3);
    expect(new Set(forecast.events.map((event) => event.pattern_key))).toEqual(new Set(["streamco"]));
  });

  it("keeps to its own day after a late one", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 6);

    expect(await datesFor(40)).toEqual([[key(0), "detected"], ["2026-03-06", "detected"]]);
  });

  it.each([
    ["week", 7, [0, 7, 14, 21, 28]],
    ["two weeks", 14, [0, 14, 28]],
  ])("repeats every %s", async (_cadence, gap, expected) => {
    const cheque = await createCheque();
    for (let days = -84; days < 0; days += gap) await pay(cheque.id, inDays(days));

    expect(await datesFor(15)).toEqual(expected.filter((days) => days <= 15).map((days) => [key(days), "detected"]));
    expect(await datesFor(29)).toEqual(expected.map((days) => [key(days), "detected"]));
  });

  it("does not show a late one twice when it repeats every two weeks", async () => {
    const cheque = await createCheque();
    // Due four days ago, and next in ten days.
    for (let days = -88; days < -4; days += 14) await pay(cheque.id, inDays(days));

    expect(await datesFor(20)).toEqual([[key(0), "detected"], [key(10), "detected"]]);
  });

  it("gives way only to the payment entered nearest to it", async () => {
    const cheque = await createCheque();
    for (let days = -83; days < 0; days += 7) await pay(cheque.id, inDays(days));
    // Guessed for 1, 8 and 15 days from now.
    await pay(cheque.id, inDays(8), "Streamco");

    expect(await datesFor(16)).toEqual([[key(1), "detected"], [key(8), "transaction"], [key(15), "detected"]]);
  });

  it("gives way to a one-off commitment for that month only", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 15);
    await prisma.commitment.create({
      data: { description: "Streamco", accountId: cheque.id, amountMinor: 10_000n, dueDate: inDays(5) },
    });

    expect(await datesFor(40)).toEqual([["2026-02-15", "commitment"], ["2026-03-15", "detected"]]);
  });

  it("does not carry on after a bill you gave an end date", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 15);
    await prisma.recurringPayment.create({
      data: {
        name: "Streamco",
        accountId: cheque.id,
        amountMinor: 10_000n,
        frequency: "monthly",
        dayOfMonth: 15,
        startDate: inDays(5),
        nextDueDate: inDays(5),
        endDate: new Date("2026-03-31T00:00:00.000Z"),
      },
    });

    expect(await datesFor(90)).toEqual([["2026-02-15", "recurring"], ["2026-03-15", "recurring"]]);
  });
});

describe("the screens that read guessed payments", () => {
  it("sets every one left in the month aside in the budget", async () => {
    const cheque = await createCheque();
    for (let days = -84; days < 0; days += 7) await pay(cheque.id, inDays(days));
    const category = await prisma.category.create({ data: { name: "Home", slug: "home", type: "expense" } });
    await prisma.budget.create({
      data: {
        periodStart: new Date("2026-02-01T00:00:00.000Z"),
        periodEnd: new Date("2026-02-28T00:00:00.000Z"),
        name: "February",
        lines: { create: { categoryId: category.id, plannedMinor: 500_000n } },
      },
    });

    // Due on 10, 17 and 24 February.
    expect(await getBudget(today)).toMatchObject({ committed_minor: 30_000 });
  });

  it("lists each as waiting in forecast accuracy", async () => {
    const cheque = await createCheque();
    await payMonthly(cheque.id, 15);

    const { items } = await buildReconciliation(today, inDays(40));

    expect(items.map((item) => [item.date, item.status])).toEqual([["2026-02-15", "pending"], ["2026-03-15", "pending"]]);
    expect(new Set(items.map((item) => item.reference_id)).size).toBe(2);
  });
});
