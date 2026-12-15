import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { accountBalances } from "@/lib/finance/accounts";

async function createCard() {
  return prisma.account.create({
    data: { name: "Credit card", type: "credit_card", currency: "ZAR", createdAt: new Date() },
  });
}

async function addCharge(accountId: number, amountMinor: number, status: "posted" | "pending") {
  await prisma.transaction.create({
    data: {
      accountId,
      occurredOn: new Date("2026-12-10T00:00:00Z"),
      description: "GROCER",
      amountMinor: BigInt(amountMinor),
      direction: "out",
      type: "expense",
      status,
      createdAt: new Date(),
    },
  });
}

async function setBalance(accountId: number, minor: number) {
  const { PATCH } = await import("@/app/api/v1/accounts/[id]/route");
  const response = await PATCH(
    new NextRequest(`http://localhost/api/v1/accounts/${accountId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ set_balance_minor: minor }),
    }),
    { params: Promise.resolve({ id: String(accountId) }) },
  );
  if (response.status !== 200) {
    throw new Error(`Update failed with ${response.status}: ${await response.text()}`);
  }
}

async function balanceOf(accountId: number) {
  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  return Number((await accountBalances([account])).get(accountId));
}

describe("setting an account balance", () => {
  it("lands on the exact number even with a pending card charge", async () => {
    const card = await createCard();
    await addCharge(card.id, -100_000, "posted");
    await addCharge(card.id, -20_000, "pending");

    await setBalance(card.id, -710_000);

    expect(await balanceOf(card.id)).toBe(-710_000);
  });

  it("can set a card back to exactly nothing owed", async () => {
    const card = await createCard();
    await addCharge(card.id, -45_000, "pending");

    await setBalance(card.id, 0);

    expect(await balanceOf(card.id)).toBe(0);
  });
});
