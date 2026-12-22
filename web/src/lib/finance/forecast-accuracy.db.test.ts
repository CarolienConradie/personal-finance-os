import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/cashflow/reconciliation/route";
import { addDays, dateKey } from "@/lib/dates";
import { prisma } from "@/lib/db";
import type { ReconciliationData } from "@/lib/finance/api";

const today = new Date("2026-02-10T00:00:00.000Z");
const inDays = (days: number) => addDays(today, days);
const key = (days: number) => dateKey(inDays(days));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-10T08:00:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

function createAccount(name: string, type = "cheque", openingBalanceMinor = 1_000_000n) {
  return prisma.account.create({ data: { name, type, currency: "ZAR", openingBalanceMinor } });
}

function pay(accountId: number, day: Date, amountMinor: number, description: string, type = "expense") {
  return prisma.transaction.create({
    data: { accountId, occurredOn: day, description, amountMinor: BigInt(-amountMinor), direction: "debit", type },
  });
}

async function move(fromId: number, toId: number, day: Date, amountMinor: number) {
  await pay(fromId, day, amountMinor, "Banking app", "transfer");
  await prisma.transaction.create({
    data: {
      accountId: toId, occurredOn: day, description: "Received", amountMinor: BigInt(amountMinor),
      direction: "credit", type: "transfer",
    },
  });
}

/** R100 on the 15th of each of these months. */
async function payOnThe15th(accountId: number, months: string[]) {
  for (const month of months) await pay(accountId, new Date(`${month}-15T00:00:00.000Z`), 10_000, "STREAMCO");
}

/** A bill due in `days`, and after that a year apart. */
function createBill(accountId: number, days: number, amountMinor: number, name: string, transferToAccountId?: number) {
  return prisma.recurringPayment.create({
    data: {
      name, accountId, transferToAccountId, amountMinor: BigInt(amountMinor), frequency: "annually",
      startDate: inDays(days), nextDueDate: inDays(days),
    },
  });
}

async function createCard(days: number, statementBalanceMinor: number) {
  const card = await createAccount("Blue card", "credit_card", -900_000n);
  await prisma.creditCardDetail.create({
    data: {
      accountId: card.id, creditLimitMinor: 5_000_000n, statementBalanceMinor: BigInt(statementBalanceMinor),
      paymentStrategy: "statement", nextPaymentDueDate: inDays(days), paymentDueDay: inDays(days).getUTCDate(),
    },
  });
  return card;
}

/** What the page shows: the last 30 days, from 11 January to 10 February. */
async function accuracy() {
  const { data } = (await (await GET()).json()) as { data: ReconciliationData };
  return {
    range: [data.from, data.to],
    items: data.items.map((item) => [item.date, item.label, item.status, item.forecast_minor, item.actual_minor]),
    outliers: data.items.filter((item) => item.outlier).map((item) => item.label),
    summary: data.summary,
  };
}

const nothingCompared = { forecast_outflow_minor: 0, actual_outflow_minor: 0, variance_minor: 0 };

describe("forecast accuracy over the last 30 days", () => {
  it("compares up to today, and leaves out what is still to come", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, 3, 50_000, "Northwind Internet");

    expect(await accuracy()).toMatchObject({ range: [key(-30), key(0)], items: [] });
  });

  it("adds everyday spending up instead of listing or comparing it", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createAccount("Blue card", "credit_card", 0n);
    const savings = await createAccount("Rainy day", "savings", 0n);
    await pay(cheque.id, inDays(-20), 48_000, "Corner Market");
    await pay(cheque.id, inDays(-9), 3_500, "Bean Cafe");
    await pay(card.id, inDays(0), 12_500, "Book Nook");
    await pay(cheque.id, inDays(-31), 70_000, "Too Long Ago");
    // Money moved between your own accounts is not spent.
    await move(cheque.id, savings.id, inDays(-6), 200_000);

    const { items, summary } = await accuracy();

    expect(items).toEqual([]);
    expect(summary).toMatchObject({ ...nothingCompared, everyday_spend_minor: 64_000, everyday_spend_count: 3 });
  });

  it("does not take a purchase for a bill because it cost about as much", async () => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, -12, 50_000, "Northwind Internet");
    await pay(cheque.id, inDays(-11), 48_000, "Corner Market");

    const { items, summary } = await accuracy();

    expect(items).toEqual([[key(-12), "Northwind Internet", "missed", 50_000, null]]);
    expect(summary).toMatchObject({
      forecast_outflow_minor: 50_000, actual_outflow_minor: 0, variance_minor: -50_000, everyday_spend_minor: 48_000,
    });
  });

  it.each([
    [-3, "pending", nothingCompared],
    [-8, "missed", { forecast_outflow_minor: 50_000, actual_outflow_minor: 0, variance_minor: -50_000 }],
  ])("has a bill due %d days from now as %s", async (days, status, totals) => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, days, 50_000, "Northwind Internet");

    const { items, summary } = await accuracy();

    expect(items).toEqual([[key(days), "Northwind Internet", status, 50_000, null]]);
    expect(summary).toMatchObject(totals);
  });

  it("leaves a bill you marked paid out of the totals until its transaction is there", async () => {
    const cheque = await createAccount("Cheque");
    const bill = await createBill(cheque.id, -9, 50_000, "Northwind Internet");
    await prisma.recurringOccurrence.create({
      data: { recurringPaymentId: bill.id, dueDate: inDays(-9), amountMinor: 50_000n, status: "paid" },
    });

    const { items, summary } = await accuracy();

    expect(items).toEqual([[key(-9), "Northwind Internet", "settled", 50_000, null]]);
    expect(summary).toMatchObject(nothingCompared);
  });

  it("knows a planned transfer by the account it reached", async () => {
    const cheque = await createAccount("Cheque");
    const savings = await createAccount("Rainy day", "savings", 0n);
    await createBill(cheque.id, -5, 200_000, "Monthly saving", savings.id);
    await move(cheque.id, savings.id, inDays(-4), 210_000);

    expect((await accuracy()).items).toEqual([[key(-5), "Monthly saving", "matched", 200_000, 210_000]]);
  });
});

describe("a payment near the edge of the 30 days, in forecast accuracy", () => {
  it.each([
    ["paid early for a bill due after today", 3, -1],
    ["paid late for a bill due before they start", -32, -29],
  ])("is matched on the day it was made when it was %s", async (_which, due, paid) => {
    const cheque = await createAccount("Cheque");
    await createBill(cheque.id, due, 50_000, "Northwind Internet");
    await pay(cheque.id, inDays(paid), 50_000, "Northwind");

    const { items, summary } = await accuracy();

    expect(items).toEqual([[key(paid), "Northwind Internet", "matched", 50_000, 50_000]]);
    expect(summary).toMatchObject({ everyday_spend_minor: 0 });
  });

  it.each([
    ["is in the 30 days", 5, -3, 1],
    ["was before them", -28, -33, 0],
  ])("goes by when it was made for a bill you marked paid, when that %s", async (_which, due, paid, listed) => {
    const cheque = await createAccount("Cheque");
    const bill = await createBill(cheque.id, due, 50_000, "Northwind Internet");
    const payment = await pay(cheque.id, inDays(paid), 50_000, "Debit order");
    await prisma.recurringOccurrence.create({
      data: {
        recurringPaymentId: bill.id, dueDate: inDays(due), amountMinor: 50_000n, status: "paid", transactionId: payment.id,
      },
    });

    expect((await accuracy()).items).toEqual(
      [[key(paid), "Northwind Internet", "matched", 50_000, 50_000]].slice(0, listed),
    );
  });

  it("shows what is already paid towards a card that is due weeks from now", async () => {
    const cheque = await createAccount("Cheque");
    const card = await createCard(15, 250_000);
    await move(cheque.id, card.id, inDays(-6), 100_000);
    await move(cheque.id, card.id, inDays(-2), 90_000);

    const { items, summary } = await accuracy();

    expect(items).toEqual([[key(-2), "Credit card payment due · part paid", "matched", 190_000, 190_000]]);
    expect(summary).toMatchObject({ variance_minor: 0 });
  });
});

describe("a payment guessed from past ones, in forecast accuracy", () => {
  it.each([
    [13_000, []],
    [40_000, ["Streamco"]],
  ])("is matched when it came to R%d cents, and flagged when that is far off", async (amount, outliers) => {
    const cheque = await createAccount("Cheque");
    await payOnThe15th(cheque.id, ["2025-10", "2025-11", "2025-12"]);
    await pay(cheque.id, new Date("2026-01-18T00:00:00.000Z"), amount, "STREAMCO");

    const result = await accuracy();

    expect(result.items).toEqual([["2026-01-15", "Streamco", "matched", 10_000, amount]]);
    expect(result.outliers).toEqual(outliers);
    expect(result.summary).toMatchObject({ everyday_spend_minor: 0, variance_minor: amount - 10_000 });
  });

  it("is missed once it is too late to wait for", async () => {
    const cheque = await createAccount("Cheque");
    await payOnThe15th(cheque.id, ["2025-10", "2025-11", "2025-12"]);

    expect((await accuracy()).items).toEqual([["2026-01-15", "Streamco", "missed", 10_000, null]]);
  });

  it("is still waited for when it is a few days late", async () => {
    const cheque = await createAccount("Cheque");
    for (const month of ["2025-11", "2025-12", "2026-01"]) {
      await pay(cheque.id, new Date(`${month}-06T00:00:00.000Z`), 10_000, "STREAMCO");
    }

    expect((await accuracy()).items).toEqual([["2026-02-06", "Streamco", "pending", 10_000, null]]);
  });

  it("goes only by payments from before the 30 days", async () => {
    const cheque = await createAccount("Cheque");
    // Two payments were not enough to guess from by 11 January.
    await payOnThe15th(cheque.id, ["2025-11", "2025-12", "2026-01"]);

    const { items, summary } = await accuracy();

    expect(items).toEqual([]);
    expect(summary).toMatchObject({ everyday_spend_minor: 10_000 });
  });

  it("is compared every week when it repeats weekly", async () => {
    const cheque = await createAccount("Cheque");
    for (let days = -101; days <= -3; days += 7) {
      if (days !== -17) await pay(cheque.id, inDays(days), 10_000, "STREAMCO");
    }

    expect((await accuracy()).items.map(([date, , status]) => [date, status])).toEqual([
      [key(-24), "matched"],
      [key(-17), "missed"],
      [key(-10), "matched"],
      [key(-3), "matched"],
    ]);
  });

  it("gives way to the bill for the same payment", async () => {
    const cheque = await createAccount("Cheque");
    await payOnThe15th(cheque.id, ["2025-10", "2025-11", "2025-12", "2026-01"]);
    await createBill(cheque.id, -26, 10_000, "Streamco");

    expect((await accuracy()).items).toEqual([["2026-01-15", "Streamco", "matched", 10_000, 10_000]]);
  });
});
