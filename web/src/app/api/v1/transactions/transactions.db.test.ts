import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { TransactionsResponse } from "@/lib/finance/api";
import { createAccount } from "../../../../../test/fixtures";

interface Seeded {
  everyday: number;
  savings: number;
  travel: number;
}

let accounts: Seeded;

async function addTransactions(
  accountId: number,
  rows: Array<{ description: string; amountMinor: number; type: string; day?: number }>,
) {
  await prisma.transaction.createMany({
    data: rows.map((row) => ({
      accountId,
      occurredOn: new Date(`2026-11-${String(row.day ?? 10).padStart(2, "0")}T00:00:00Z`),
      description: row.description,
      amountMinor: BigInt(row.amountMinor),
      direction: row.amountMinor >= 0 ? "credit" : "debit",
      type: row.type,
      createdAt: new Date(),
    })),
  });
}

async function list(query: string): Promise<TransactionsResponse> {
  const { GET } = await import("@/app/api/v1/transactions/route");
  const response = await GET(new NextRequest(`http://localhost/api/v1/transactions${query}`));
  if (response.status !== 200) {
    throw new Error(`List failed with ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as TransactionsResponse;
}

function descriptions(response: TransactionsResponse) {
  return response.data.map((transaction) => transaction.description).sort();
}

beforeEach(async () => {
  const [everyday, savings, travel] = await Promise.all([
    createAccount("Everyday account"),
    createAccount("Savings pot"),
    createAccount("Travel card"),
  ]);
  accounts = { everyday: everyday.id, savings: savings.id, travel: travel.id };

  await addTransactions(accounts.everyday, [
    { description: "MADE-UP SALARY", amountMinor: 1_000_000, type: "income" },
    { description: "CORNER GROCER", amountMinor: -120_000, type: "expense" },
  ]);
  await addTransactions(accounts.savings, [
    { description: "SAVINGS INTEREST", amountMinor: 5_000, type: "interest" },
  ]);
  await addTransactions(accounts.travel, [
    { description: "TRAIN TICKET", amountMinor: -30_000, type: "expense" },
    { description: "CARD FEE", amountMinor: -2_000, type: "fee" },
  ]);
});

describe("listing transactions by account", () => {
  it("shows every account when none is picked", async () => {
    const response = await list("");

    expect(response.meta.total).toBe(5);
    expect(response.summary).toEqual({
      income_minor: 1_005_000,
      expenses_minor: 152_000,
      net_minor: 853_000,
    });
  });

  it("shows only the one account picked, and totals only its transactions", async () => {
    const response = await list(`?account_id=${accounts.travel}`);

    expect(descriptions(response)).toEqual(["CARD FEE", "TRAIN TICKET"]);
    expect(response.meta.total).toBe(2);
    expect(response.summary).toEqual({ income_minor: 0, expenses_minor: 32_000, net_minor: -32_000 });
  });

  it("shows several accounts picked with a repeated account_id", async () => {
    const response = await list(`?account_id=${accounts.everyday}&account_id=${accounts.savings}`);

    expect(descriptions(response)).toEqual(["CORNER GROCER", "MADE-UP SALARY", "SAVINGS INTEREST"]);
    expect(response.meta.total).toBe(3);
    expect(response.summary).toEqual({
      income_minor: 1_005_000,
      expenses_minor: 120_000,
      net_minor: 885_000,
    });
  });

  it("reads a comma list of account ids the same way", async () => {
    const response = await list(`?account_id=${accounts.everyday},${accounts.savings}`);

    expect(descriptions(response)).toEqual(["CORNER GROCER", "MADE-UP SALARY", "SAVINGS INTEREST"]);
  });

  it("combines the accounts with the type filter", async () => {
    const response = await list(`?account_id=${accounts.everyday}&account_id=${accounts.travel}&type=expense`);

    expect(descriptions(response)).toEqual(["CORNER GROCER", "TRAIN TICKET"]);
    expect(response.summary.expenses_minor).toBe(150_000);
  });

  it("ignores ids that are not numbers, as a single bad id always was", async () => {
    const response = await list("?account_id=abc");

    expect(response.meta.total).toBe(5);
  });

  it("pages within the picked accounts and keeps them in the paging links", async () => {
    await addTransactions(
      accounts.savings,
      Array.from({ length: 11 }, (_, index) => ({
        description: `TOP-UP ${index + 1}`,
        amountMinor: 10_000,
        type: "transfer",
        day: index + 1,
      })),
    );

    const first = await list(`?account_id=${accounts.savings}&per_page=10`);
    expect(first.meta.total).toBe(12);
    expect(first.meta.last_page).toBe(2);
    expect(first.data).toHaveLength(10);

    const next = new URL(first.links.next!);
    expect(next.searchParams.getAll("account_id")).toEqual([String(accounts.savings)]);

    const second = await list(next.search);
    expect(second.meta.current_page).toBe(2);
    expect(second.data).toHaveLength(2);
    expect(second.data.every((transaction) => transaction.account_id === accounts.savings)).toBe(true);
  });
});
