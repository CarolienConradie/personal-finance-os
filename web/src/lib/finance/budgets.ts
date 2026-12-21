import { prisma } from "@/lib/db";
import { addDays, addMonthsNoOverflow, dateKey, endOfMonth, startOfDay, startOfMonth } from "@/lib/dates";
import type {
  BudgetLine,
  BudgetSuggestion,
  BudgetSuggestionCategory,
  BudgetSuggestionGroup,
  BudgetSummary,
  BudgetUsageMonth,
} from "@/lib/finance/api";
import { buildForecast } from "@/lib/finance/cashflow";
import {
  budgetGroups,
  countedStatuses,
  descendantIds,
  excludedFromBudgetSlugs,
  groupForSlug,
  toDateString,
  toMoney,
  transferCategorySlugs,
} from "@/lib/finance/shared";

const DAY_MS = 86400000;

function descriptionWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length >= 4);
}

/**
 * What a month still has to set aside: the commitments due in it that have not yet
 * gone out.
 *
 * The forecast leaves out a commitment paid before it was due, but lists every other one
 * it knows about, paid or not, because one that left the account but was never ticked
 * off is still scheduled as far as it can tell. So each is looked for among the month's
 * actual spending and dropped once found.
 *
 * That search used to match on amount alone, against anything spent that month. Four
 * R500 transfers could be "paid" by four R500 grocery runs, and an obligation would
 * fall out of the reserve on the strength of an unrelated purchase. Now a payment has
 * to land within ten days of when the commitment was due, and among the candidates the
 * one whose description shares a word with it, or that came out of the same account,
 * wins. The account is a preference rather than a rule: a debit you set up against
 * your cheque account is often settled on a card instead.
 *
 * Inferred items are left in. They are guesses about what is still to come, and
 * nothing has been seen to settle them. So are payments you entered for a later date: a
 * purchase like one last week is not that payment. One left out of the budget is not
 * set aside.
 */
export function reservedForMonth(
  events: Array<{
    date: string;
    kind: string;
    title: string;
    amount_minor: number;
    account_id: number | null;
    transaction_id?: number;
    exclude_from_budget?: boolean;
    due_on?: string;
  }>,
  spending: Array<{
    id: number;
    accountId: number;
    occurredOn: Date;
    description: string;
    amountMinor: bigint;
  }>,
  monthStart: Date,
  monthEnd: Date,
): bigint {
  const outgoing = events.filter(
    (event) =>
      event.amount_minor < 0
      && event.kind !== "income"
      && event.kind !== "credit_card"
      && !event.exclude_from_budget,
  );

  let reserved = outgoing.reduce((total, event) => total + BigInt(Math.abs(event.amount_minor)), 0n);

  const payments = spending.filter(
    (transaction) =>
      transaction.amountMinor < 0n
      && transaction.occurredOn >= monthStart
      && transaction.occurredOn <= monthEnd,
  );
  const claimed = new Set<number>();

  // Largest commitments first, so a big one is not robbed of its payment by a small
  // one that merely falls within tolerance of it.
  const settleable = outgoing
    .filter((event) => event.kind !== "detected" && event.transaction_id === undefined)
    .sort((a, b) => Math.abs(b.amount_minor) - Math.abs(a.amount_minor));

  for (const event of settleable) {
    const due = new Date(`${event.due_on ?? event.date}T00:00:00.000Z`).getTime();
    const owed = BigInt(Math.abs(event.amount_minor));
    const tolerance = owed / 10n > 500n ? owed / 10n : 500n;
    const words = descriptionWords(event.title);

    let best: { id: number; score: number } | null = null;

    for (const payment of payments) {
      if (claimed.has(payment.id)) continue;

      const days = Math.abs(Math.round((payment.occurredOn.getTime() - due) / DAY_MS));
      if (days > 10) continue;

      const paid = -payment.amountMinor;
      const difference = paid > owed ? paid - owed : owed - paid;
      if (difference > tolerance) continue;

      const haystack = payment.description.toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const named = words.some((word) => haystack.includes(word));
      const sameAccount = event.account_id !== null && event.account_id === payment.accountId;

      const score = days * 100000
        + Number(difference)
        - (named ? 400000 : 0)
        - (sameAccount ? 200000 : 0);

      if (best === null || score < best.score) best = { id: payment.id, score };
    }

    if (best) {
      claimed.add(best.id);
      reserved = reserved > owed ? reserved - owed : 0n;
    }
  }

  return reserved;
}

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** What a month's plan is called when it is not given a name of its own. */
export function defaultPlanName(periodStart: Date): string {
  return `Monthly plan — ${monthNames[periodStart.getUTCMonth()]} ${periodStart.getUTCFullYear()}`;
}

export async function getBudget(asOfInput?: Date): Promise<BudgetSummary | null> {
  const asOf = startOfDay(asOfInput ?? new Date());
  const monthStart = startOfMonth(asOf);
  const monthEnd = endOfMonth(monthStart);

  // A month with no plan of its own runs on the latest one saved before it, just as the
  // usage history treats a plan as in force until it is replaced. Looking only for this
  // month's plan left the first of every month with no budget at all until the
  // envelopes were saved again.
  const budget = await prisma.budget.findFirst({
    where: { periodStart: { lte: monthStart } },
    include: { lines: { include: { category: true } } },
    orderBy: { periodStart: "desc" },
  });

  if (!budget) return null;

  const carriedOver = budget.periodStart.getTime() !== monthStart.getTime();

  const previousMonthStart = addMonthsNoOverflow(monthStart, -1);
  const previousMonthEnd = addDays(monthStart, -1);

  const [categories, previousBudget, transactions, previousTransactions] = await Promise.all([
    prisma.category.findMany({
      select: { id: true, parentId: true, name: true, slug: true, type: true, color: true },
    }),
    // The plan last month actually ran on: its own, or the most recent one saved
    // before it. Never this month's, which would rewrite last month every time the
    // current envelopes are edited.
    prisma.budget.findFirst({
      where: { periodStart: { lte: previousMonthStart } },
      include: { lines: true },
      orderBy: { periodStart: "desc" },
    }),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: monthStart, lte: asOf },
        excludeFromReports: false,
        excludeFromBudget: false,
        type: { in: ["expense", "fee", "transfer"] },
      },
      include: { category: { select: { slug: true } } },
    }),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: previousMonthStart, lte: previousMonthEnd },
        excludeFromReports: false,
        excludeFromBudget: false,
        type: { in: ["expense", "fee", "transfer"] },
      },
      include: { category: { select: { slug: true } } },
    }),
  ]);

  const spendingFor = (
    items: typeof transactions,
  ) => items.filter(
    (transaction) =>
      transaction.type !== "transfer"
      || !transaction.category
      || !transferCategorySlugs.has(transaction.category.slug),
  );

  const spending = spendingFor(transactions);
  const previousSpending = spendingFor(previousTransactions);
  const actualFor = (ids: number[], spendingItems: typeof spending) => {
    let actual = 0n;

    for (const transaction of spendingItems) {
      if (transaction.categoryId === null || !ids.includes(transaction.categoryId)) continue;
      if (transaction.type === "transfer") {
        if (transaction.amountMinor < 0n) actual += -transaction.amountMinor;
        continue;
      }
      if (transaction.amountMinor < 0n) actual += -transaction.amountMinor;
    }

    return actual;
  };

  const previousPlannedByCategory = new Map(
    (previousBudget?.lines ?? []).map((line) => [line.categoryId, line.plannedMinor]),
  );

  const budgetedIds = new Set<number>();
  const lines: BudgetLine[] = [];

  for (const line of budget.lines) {
    if (!line.category) continue;

    const ids = descendantIds(line.category.id, categories);
    for (const id of ids) budgetedIds.add(id);

    const actual = actualFor(ids, spending);
    const previousActual = actualFor(ids, previousSpending);
    // An envelope the earlier plan did not have was planned at nothing, which is a
    // real comparison; no plan at all is not, and reports nothing rather than
    // pretending last month was measured against today's numbers.
    const previousPlanned = previousBudget === null
      ? null
      : previousPlannedByCategory.get(line.category.id) ?? 0n;
    const hasPreviousSpend = previousSpending.some(
      (transaction) => transaction.categoryId !== null && ids.includes(transaction.categoryId),
    );
    const hasPrevious = previousBudget !== null || hasPreviousSpend;
    const planned = line.plannedMinor;

    lines.push({
      id: line.id,
      category_id: line.category.id,
      category: line.category.name,
      slug: line.category.slug,
      type: line.category.type,
      group: groupForSlug(line.category.slug),
      color: line.category.color ?? "#64748b",
      planned_minor: toMoney(planned),
      actual_minor: toMoney(actual),
      remaining_minor: toMoney(planned - actual),
      percent: planned > 0n
        ? Math.round(Math.min(999, (Number(actual) / Number(planned)) * 100) * 10) / 10
        : 0,
      prior_month_planned_minor: previousPlanned === null ? null : toMoney(previousPlanned),
      prior_month_spent_minor: hasPrevious ? toMoney(previousActual) : null,
      prior_month_variance_minor: previousPlanned === null
        ? null
        : toMoney(previousPlanned - previousActual),
      prior_month_plan_from: previousBudget === null
        ? null
        : toDateString(previousBudget.periodStart).slice(0, 7),
    });
  }

  let unbudgeted = 0n;
  for (const transaction of spending) {
    if (transaction.type === "transfer") continue;
    if (transaction.categoryId !== null && budgetedIds.has(transaction.categoryId)) continue;
    if (transaction.amountMinor < 0n) unbudgeted += -transaction.amountMinor;
  }

  const plannedTotal = lines.reduce((total, line) => total + BigInt(line.planned_minor), 0n);
  const actualTotal = lines.reduce((total, line) => total + BigInt(line.actual_minor), 0n) + unbudgeted;

  const forecast = await buildForecast(monthStart, monthEnd);
  // A payment that paid a bill early is spoken for, so it cannot settle another one here.
  const spokenFor = new Set(forecast.already_paid.map((event) => event.transaction_id));
  const committed = reservedForMonth(
    forecast.events,
    transactions.filter((transaction) => !spokenFor.has(transaction.id)),
    monthStart,
    monthEnd,
  );

  lines.sort((a, b) => a.planned_minor - b.planned_minor);

  return {
    id: budget.id,
    // Always this month's dates, so saving from the editor writes this month's own plan
    // and leaves the one it carried over from untouched. Its name would only describe
    // the month it was saved for.
    name: carriedOver ? defaultPlanName(monthStart) : budget.name,
    period_start: toDateString(monthStart),
    period_end: toDateString(monthEnd),
    plan_from: carriedOver ? toDateString(budget.periodStart).slice(0, 7) : null,
    planned_minor: toMoney(plannedTotal),
    actual_minor: toMoney(actualTotal),
    remaining_minor: toMoney(plannedTotal - actualTotal),
    committed_minor: toMoney(committed),
    remaining_after_committed_minor: toMoney(plannedTotal - actualTotal - committed),
    unbudgeted_minor: toMoney(unbudgeted),
    lines,
  };
}

/**
 * The plan a given month actually ran on: the most recent one saved on or before it,
 * or none at all if the month predates every plan.
 *
 * Editing your envelopes is a decision about the month you make it in and the ones
 * after. Measuring finished months against today's numbers made the whole history
 * shuffle up and down with every edit, and told you that a month you never budgeted
 * came in over or under.
 *
 * `plans` must be sorted by periodStart ascending.
 */
export function planInForce<T extends { periodStart: Date }>(
  plans: T[],
  monthStart: Date,
): T | undefined {
  let match: T | undefined;
  for (const plan of plans) {
    if (plan.periodStart.getTime() > monthStart.getTime()) break;
    match = plan;
  }
  return match;
}

export async function getBudgetUsage(asOfInput?: Date, months = 6): Promise<BudgetUsageMonth[]> {
  const asOf = startOfDay(asOfInput ?? new Date());
  const currentMonth = startOfMonth(asOf);
  const monthStarts = Array.from(
    { length: months },
    (_, index) => addMonthsNoOverflow(currentMonth, index - months + 1),
  );

  const [budgets, transactions] = await Promise.all([
    // Every plan saved up to now, not only the ones landing exactly on these months:
    // a plan set in September is what August's successor months were measured against
    // until a new one replaced it.
    prisma.budget.findMany({
      where: { periodStart: { lte: currentMonth } },
      include: { lines: true },
      orderBy: { periodStart: "asc" },
    }),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: monthStarts[0], lte: asOf },
        excludeFromReports: false,
        excludeFromBudget: false,
        type: { in: ["expense", "fee", "transfer"] },
      },
      include: { category: { select: { slug: true } } },
    }),
  ]);

  const spending = transactions.filter(
    (transaction) =>
      transaction.type !== "transfer"
      || !transaction.category
      || !transferCategorySlugs.has(transaction.category.slug),
  );

  return monthStarts.map((monthStart, index) => {
    const budget = planInForce(budgets, monthStart);
    const planned = budget
      ? budget.lines.reduce((total, line) => total + line.plannedMinor, 0n)
      : null;
    const monthEnd = index === months - 1 ? asOf : endOfMonth(monthStart);
    const actual = spending.reduce((total, transaction) => {
      if (transaction.occurredOn < monthStart || transaction.occurredOn > monthEnd) {
        return total;
      }
      // Same rule as the month's envelopes: only money going out counts as spend.
      return transaction.amountMinor < 0n ? total + -transaction.amountMinor : total;
    }, 0n);

    return {
      month: dateKey(monthStart).slice(0, 7),
      label: new Intl.DateTimeFormat("en-ZA", {
        timeZone: "Africa/Johannesburg",
        month: "short",
        year: "2-digit",
      }).format(monthStart),
      planned_minor: planned === null ? null : toMoney(planned),
      actual_minor: toMoney(actual),
      used_percent: planned !== null && planned > 0n
        ? Math.round(Math.min(999, (Number(actual) / Number(planned)) * 100) * 10) / 10
        : 0,
      is_current: dateKey(monthStart) === dateKey(currentMonth),
      /** Which month's plan this is measured against; null when none was set yet. */
      plan_from_month: budget ? dateKey(budget.periodStart).slice(0, 7) : null,
    };
  });
}

export async function getBudgetSuggestion(asOfInput?: Date, months = 3): Promise<BudgetSuggestion> {
  const today = startOfDay(asOfInput ?? new Date());
  const monthStarts: Date[] = [];
  for (let offset = 1; offset <= months; offset += 1) {
    monthStarts.push(addMonthsNoOverflow(startOfMonth(today), -offset));
  }
  monthStarts.sort((a, b) => a.getTime() - b.getTime());

  const from = monthStarts[0];
  const to = addDays(startOfMonth(today), -1);

  const categories = await prisma.category.findMany({
    where: { parentId: null, type: "expense", isActive: true },
    include: { children: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const rootByCategoryId = new Map<number, number>();
  for (const root of categories) {
    rootByCategoryId.set(root.id, root.id);
    for (const child of root.children) {
      if (!excludedFromBudgetSlugs.has(child.slug)) {
        rootByCategoryId.set(child.id, root.id);
      }
    }
  }

  const spend = await prisma.transaction.findMany({
    where: {
      deletedAt: null,
      status: { in: [...countedStatuses] },
      occurredOn: { gte: from, lte: to },
      excludeFromReports: false,
      excludeFromBudget: false,
      type: { in: ["expense", "fee"] },
      categoryId: { in: [...rootByCategoryId.keys()] },
    },
    select: { categoryId: true, amountMinor: true },
  });

  const totals = new Map<number, number>();
  for (const root of categories) totals.set(root.id, 0);

  for (const transaction of spend) {
    if (transaction.categoryId === null) continue;
    const rootId = rootByCategoryId.get(transaction.categoryId);
    if (rootId === undefined) continue;
    totals.set(rootId, (totals.get(rootId) ?? 0) + Math.abs(Number(transaction.amountMinor)));
  }

  const salaryCategories = await prisma.category.findMany({
    where: { slug: "income.salary" },
    select: { id: true },
  });

  const incomeRows = await prisma.transaction.aggregate({
    where: {
      deletedAt: null,
      status: "posted",
      occurredOn: { gte: from, lte: to },
      excludeFromReports: false,
      type: "income",
      categoryId: { in: salaryCategories.map((category) => category.id) },
    },
    _sum: { amountMinor: true },
  });

  const incomeMinor = Number(incomeRows._sum.amountMinor ?? 0n);
  const incomeMonthly = Math.round(incomeMinor / months);
  const setting = await prisma.setting.findFirst({ select: { savingsGoalMinor: true } });
  const defaultSavingsGoal = Math.round((incomeMonthly * 0.2) / 100) * 100;
  const savingsGoal =
    setting?.savingsGoalMinor === null || setting?.savingsGoalMinor === undefined
      ? defaultSavingsGoal
      : Number(setting.savingsGoalMinor);
  const savingsGoalIsCustom =
    setting?.savingsGoalMinor !== null && setting?.savingsGoalMinor !== undefined;
  const available = Math.max(0, incomeMonthly - savingsGoal);

  const raw = categories
    .map((category) => {
      const average = Math.round((totals.get(category.id) ?? 0) / months);
      const buffered = Math.round((average * 1.1) / 100) * 100;
      return {
        category_id: category.id,
        name: category.name,
        slug: category.slug,
        color: category.color ?? "",
        group: groupForSlug(category.slug),
        average_minor: average,
        suggested_raw_minor: buffered,
      };
    })
    .filter((category) => category.suggested_raw_minor > 0);

  const rawTotal = raw.reduce((total, category) => total + category.suggested_raw_minor, 0);
  const scale = rawTotal > 0 && available > 0 ? Math.min(1, available / rawTotal) : 1;

  const items: BudgetSuggestionCategory[] = raw
    .map((category) => ({
      category_id: category.category_id,
      name: category.name,
      slug: category.slug,
      color: category.color,
      group: category.group,
      average_minor: category.average_minor,
      suggested_minor: Math.round((category.suggested_raw_minor * scale) / 100) * 100,
    }))
    .sort((a, b) => b.suggested_minor - a.suggested_minor);

  const groups: BudgetSuggestionGroup[] = budgetGroups
    .map((group) => {
      const rows = items.filter((item) => item.group === group.id);
      return {
        id: group.id,
        label: group.label,
        categories: rows,
        total_minor: rows.reduce((total, row) => total + row.suggested_minor, 0),
      };
    })
    .filter((group) => group.categories.length > 0);

  const labelFor = (date: Date) =>
    new Intl.DateTimeFormat("en-ZA", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);

  return {
    period_start: dateKey(startOfMonth(today)),
    period_end: dateKey(addDays(startOfMonth(addMonthsNoOverflow(today, 1)), -1)),
    basis_from: dateKey(from),
    basis_to: dateKey(to),
    basis_label: `${labelFor(from)} – ${labelFor(to)}`,
    months: monthStarts.map((date) => dateKey(date).slice(0, 7)),
    buffer_percent: 10,
    income_minor: incomeMonthly,
    savings_goal_minor: savingsGoal,
    savings_goal_is_custom: savingsGoalIsCustom,
    available_minor: available,
    suggested_total_minor: items.reduce((total, item) => total + item.suggested_minor, 0),
    categories: items,
    groups,
  };
}
