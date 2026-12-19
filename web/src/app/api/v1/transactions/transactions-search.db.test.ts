import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { TransactionsResponse } from "@/lib/finance/api";
import { createAccount } from "../../../../../test/fixtures";

async function search(text: string): Promise<TransactionsResponse> {
  const { GET } = await import("@/app/api/v1/transactions/route");
  const query = new URLSearchParams({ search: text });
  const response = await GET(new NextRequest(`http://localhost/api/v1/transactions?${query}`));
  if (response.status !== 200) {
    throw new Error(`Search failed with ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as TransactionsResponse;
}

beforeEach(async () => {
  const account = await createAccount();
  const shared = {
    accountId: account.id,
    occurredOn: new Date("2026-11-10T00:00:00Z"),
    direction: "debit",
    type: "expense",
    createdAt: new Date(),
  };

  await prisma.transaction.createMany({
    data: [
      { ...shared, description: "Weekly Grocery Market", amountMinor: BigInt(-50_000) },
      {
        ...shared,
        description: "Coffee",
        originalDescription: "POS PURCHASE CORNER CAFE",
        amountMinor: BigInt(-4_000),
      },
      { ...shared, description: "Rent", reference: "Flat Nine", amountMinor: BigInt(-900_000) },
    ],
  });
});

describe("searching transactions", () => {
  it.each([
    ["the description", "weekly grocery", "Weekly Grocery Market"],
    ["the description", "WEEKLY GROCERY", "Weekly Grocery Market"],
    ["the bank's original description", "corner cafe", "Coffee"],
    ["the reference", "flat nine", "Rent"],
  ])("matches %s whatever the case: %j", async (_field, text, expected) => {
    const response = await search(text);

    expect(response.data.map((transaction) => transaction.description)).toEqual([expected]);
  });

  it("counts and totals the same rows it lists", async () => {
    const response = await search("weekly grocery");

    expect(response.meta.total).toBe(1);
    expect(response.summary.expenses_minor).toBe(50_000);
  });

  it("still finds nothing for text that is not there", async () => {
    const response = await search("pharmacy");

    expect(response.meta.total).toBe(0);
  });
});
