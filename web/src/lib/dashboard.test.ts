import { describe, expect, it } from "vitest";
import { monthOutgoings, netWorthTotals } from "@/lib/dashboard";

const cheque = 1;
const savings = 2;
const card = 3;
const tfsa = 4;
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const row = (type: string, amountMinor: bigint, accountId: number, on = "2026-11-25", slug: string | null = null) => ({
  type,
  amountMinor,
  accountId,
  occurredOn: day(on),
  category: slug ? { slug } : null,
});
const arrival = (amountMinor: bigint, accountId: number, on = "2026-11-25") => ({
  amountMinor,
  accountId,
  occurredOn: day(on),
});

describe("monthOutgoings", () => {
  it("counts expenses and fees as spending", () => {
    const result = monthOutgoings([row("expense", -100000n, card), row("fee", -500n, cheque)], []);
    expect(result).toEqual({ spentMinor: 100500n, paidOutMinor: 0n });
  });

  it("counts a payment to an account at another bank", () => {
    const result = monthOutgoings([row("transfer", -50000n, cheque, "2026-11-25", "financial.savings_transfer")], []);
    expect(result.paidOutMinor).toBe(50000n);
  });

  it("leaves out a move to your own savings, which arrives on the other account", () => {
    const result = monthOutgoings(
      [row("transfer", -50000n, cheque, "2026-11-25", "financial.savings_transfer")],
      [arrival(50000n, savings, "2026-11-26")],
    );
    expect(result.paidOutMinor).toBe(0n);
  });

  it("pairs each arrival with one transfer out, so a same-day payment elsewhere still counts", () => {
    const result = monthOutgoings(
      [
        row("transfer", -50000n, cheque),
        row("transfer", -50000n, cheque),
        row("transfer", -50000n, cheque),
      ],
      [arrival(50000n, savings), arrival(50000n, tfsa)],
    );
    expect(result.paidOutMinor).toBe(50000n);
  });

  it("does not pair a transfer with money arriving in the same account, or too long after", () => {
    const result = monthOutgoings(
      [row("transfer", -50000n, cheque), row("transfer", -30000n, cheque)],
      [arrival(50000n, cheque), arrival(30000n, savings, "2026-11-30")],
    );
    expect(result.paidOutMinor).toBe(80000n);
  });

  it("leaves out card and debt repayments even before the other side comes in", () => {
    const result = monthOutgoings(
      [
        row("transfer", -760000n, cheque, "2026-11-25", "financial.credit_card_payment"),
        row("transfer", -200000n, cheque, "2026-11-25", "housing.flat_repayment"),
      ],
      [],
    );
    expect(result.paidOutMinor).toBe(0n);
  });

  it("leaves out money coming in", () => {
    const result = monthOutgoings(
      [row("transfer", 45000n, cheque), row("income", 3000000n, cheque, "2026-11-25", "income.salary")],
      [],
    );
    expect(result).toEqual({ spentMinor: 0n, paidOutMinor: 0n });
  });

  it("does not let refunds make spending negative", () => {
    expect(monthOutgoings([row("expense", 20000n, card)], []).spentMinor).toBe(0n);
  });
});

describe("netWorthTotals", () => {
  const account = (id: number, type: string, includeInNetWorth = true) => ({ id, type, includeInNetWorth });

  it("adds assets and takes off what is owed", () => {
    const totals = netWorthTotals(
      [account(1, "cheque"), account(2, "savings"), account(3, "credit_card")],
      new Map([[1, 10_000n], [2, 5_000n], [3, -2_000n]]),
    );
    expect(totals).toEqual({ assetsMinor: 15_000n, liabilitiesMinor: 2_000n, netWorthMinor: 13_000n });
  });

  it("leaves out an account marked not to count", () => {
    const accounts = [account(1, "cheque"), account(2, "investment", false), account(3, "loan", false)];
    const balances = new Map([[1, 10_000n], [2, 50_000n], [3, -30_000n]]);

    expect(netWorthTotals(accounts, balances)).toEqual({
      assetsMinor: 10_000n,
      liabilitiesMinor: 0n,
      netWorthMinor: 10_000n,
    });
  });

  it("counts a card in credit as an asset", () => {
    const totals = netWorthTotals([account(1, "credit_card")], new Map([[1, 700n]]));
    expect(totals).toEqual({ assetsMinor: 700n, liabilitiesMinor: 0n, netWorthMinor: 700n });
  });
});
