import { describe, expect, it } from "vitest";
import { safeToSpend } from "@/lib/finance/safe-to-spend";

describe("safeToSpend", () => {
  const kpis = (money: number, budget: number | null, bills: number) => ({
    discretionary_minor: money,
    budget_remaining_minor: budget,
    budget_available_minor: budget === null ? null : budget - bills,
    committed_upcoming_minor: budget === null ? bills : 999_999,
  });

  it("goes by the budget when there is more money than that, less the bills", () => {
    expect(safeToSpend(kpis(2_000_000, 1_200_000, 500_000))).toEqual({
      amount_minor: 700_000,
      short_minor: 0,
      starting_minor: 1_200_000,
      bills_minor: 500_000,
      limited_by: "budget",
    });
  });

  it("goes by the money when the budget is more than there is", () => {
    expect(safeToSpend(kpis(800_000, 1_200_000, 500_000))).toMatchObject({
      amount_minor: 300_000,
      limited_by: "money",
    });
  });

  it("is nothing, and says how much is short, when the bills are more", () => {
    expect(safeToSpend(kpis(800_000, 400_000, 500_000))).toMatchObject({ amount_minor: 0, short_minor: 100_000 });
    expect(safeToSpend(kpis(800_000, -50_000, 0))).toMatchObject({ amount_minor: 0, short_minor: 50_000 });
  });

  it("goes by the money and the next 30 days of bills without a budget", () => {
    expect(safeToSpend(kpis(800_000, null, 300_000))).toMatchObject({
      amount_minor: 500_000,
      bills_minor: 300_000,
      limited_by: "no_budget",
    });
  });
});
