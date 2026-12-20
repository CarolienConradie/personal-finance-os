import { describe, expect, it } from "vitest";
import { netWorthTotals } from "@/lib/finance/net-worth";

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

  it("counts a loan in credit as an asset", () => {
    const totals = netWorthTotals([account(1, "loan")], new Map([[1, 20_000n]]));
    expect(totals).toEqual({ assetsMinor: 20_000n, liabilitiesMinor: 0n, netWorthMinor: 20_000n });
  });

  it("takes an overdrawn account off assets", () => {
    const totals = netWorthTotals([account(1, "cheque"), account(2, "savings")], new Map([[1, -500n], [2, 2_000n]]));
    expect(totals).toEqual({ assetsMinor: 1_500n, liabilitiesMinor: 0n, netWorthMinor: 1_500n });
  });
});
