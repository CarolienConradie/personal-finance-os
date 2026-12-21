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

  it("stays missed on its own day in forecast accuracy, and waits when the range starts after it", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -3);
    const itemsFor = async (from: number, to: number) =>
      (await buildReconciliation(inDays(from), inDays(to))).items.map((item) => [item.date, item.status]);

    expect(await itemsFor(-5, 10)).toEqual([[key(-3), "missed"]]);
    expect(await itemsFor(-5, -1)).toEqual([[key(-3), "missed"]]);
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
});
