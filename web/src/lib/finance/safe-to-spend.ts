import type { Kpis } from "@/lib/finance/api";

export interface SafeToSpend {
  /** Never below zero: with too little for the bills, nothing is safe to spend. */
  amount_minor: number;
  /** How far the bills still to come go past the money or budget there is for them. */
  short_minor: number;
  /** What the amount starts from, before bills: the lower of the budget left and the money. */
  starting_minor: number;
  bills_minor: number;
  limited_by: "budget" | "money" | "no_budget";
}

/**
 * The lower of what is left in the budget and the money there is, less the bills still
 * to come. Spare cash never raises it past the budget, and a generous budget never
 * raises it past the cash. Without a budget it is the money, less the bills due in the
 * next 30 days.
 */
export function safeToSpend(
  kpis: Pick<
    Kpis,
    "discretionary_minor" | "budget_remaining_minor" | "budget_available_minor" | "committed_upcoming_minor"
  >,
): SafeToSpend {
  const money = kpis.discretionary_minor;
  const budget = kpis.budget_remaining_minor;
  const hasBudget = budget !== null && kpis.budget_available_minor !== null;

  const bills = hasBudget ? budget - kpis.budget_available_minor! : kpis.committed_upcoming_minor;
  const starting = hasBudget ? Math.min(budget, money) : money;
  const left = starting - bills;

  return {
    amount_minor: Math.max(0, left),
    short_minor: Math.max(0, -left),
    starting_minor: starting,
    bills_minor: bills,
    limited_by: !hasBudget ? "no_budget" : budget <= money ? "budget" : "money",
  };
}
