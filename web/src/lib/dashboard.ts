import "server-only";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import {
  addMonthsNoOverflow,
  dateKey,
  daysUntil,
  endOfMonth,
  fromDateKey,
  nextPaydayDetails,
  startOfDay,
  startOfMonth,
} from "@/lib/dates";
import { accountBalances, netWorthHistory } from "@/lib/finance/balances";
import { buildForecast } from "@/lib/finance/cashflow";
import { inCreditMinor, isDebtAccount, netWorthTotals, owedMinor } from "@/lib/finance/net-worth";
import { nextPayday } from "@/lib/finance/payday";
import { countedStatuses, ownTransferDays, transferCategorySlugs } from "@/lib/finance/shared";
import { getBudget } from "@/lib/finance/budgets";

function sum(values: bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}

function moneyMessage(minor: bigint, currency: string): string {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(minor) / 100);
}

type ForecastEventRow = Awaited<ReturnType<typeof buildForecast>>["events"][number];

function forecastOutflows(
  events: ForecastEventRow[],
  from: Date,
  to: Date,
  accountIds: number[],
  kind: "committed" | "inferred" | "credit_card",
): bigint {
  const fromKey = dateKey(from);
  const toKey = dateKey(to);
  const allowed = new Set(accountIds);
  let total = 0n;
  for (const event of events) {
    if (event.date < fromKey || event.date > toKey) continue;
    if (event.account_id === null) continue;
    if (kind === "credit_card") {
      if (event.kind !== "credit_card") continue;
      if (!allowed.has(event.account_id)) continue;
      if (event.amount_minor >= 0) continue;
      total += BigInt(Math.abs(event.amount_minor));
      continue;
    }
    if (!allowed.has(event.account_id)) continue;
    if (event.amount_minor >= 0) continue;
    if (kind === "inferred") {
      if (event.kind === "detected") total += BigInt(Math.abs(event.amount_minor));
      continue;
    }
    if (event.kind === "income" || event.kind === "credit_card") continue;
    if (event.kind !== "detected") {
      total += BigInt(Math.abs(event.amount_minor));
    }
  }
  return total;
}

/**
 * The dashboard shows the same envelopes as the budget page, so both read from one
 * implementation. They used to each compute their own — with different rules for
 * refunds and for which transfers count — and quietly disagreed on every envelope.
 */
async function getBudgetSummary(asOf: Date) {
  const summary = await getBudget(asOf);
  if (!summary) return null;

  return {
    id: summary.id,
    name: summary.name,
    periodStart: fromDateKey(summary.period_start),
    periodEnd: fromDateKey(summary.period_end),
    planFrom: summary.plan_from,
    plannedMinor: BigInt(summary.planned_minor),
    actualMinor: BigInt(summary.actual_minor),
    remainingMinor: BigInt(summary.remaining_minor),
    committedMinor: BigInt(summary.committed_minor),
    remainingAfterCommittedMinor: BigInt(summary.remaining_after_committed_minor),
    unbudgetedMinor: BigInt(summary.unbudgeted_minor),
    lines: summary.lines.map((line) => ({
      id: line.id,
      categoryId: line.category_id,
      category: line.category,
      slug: line.slug,
      type: line.type,
      group: line.group,
      color: line.color as string | null,
      plannedMinor: BigInt(line.planned_minor),
      actualMinor: BigInt(line.actual_minor),
      remainingMinor: BigInt(line.remaining_minor),
      percent: line.percent,
      priorMonthPlannedMinor: line.prior_month_planned_minor,
      priorMonthSpentMinor: line.prior_month_spent_minor,
      priorMonthVarianceMinor: line.prior_month_variance_minor,
      priorMonthPlanFrom: line.prior_month_plan_from,
    })),
  };
}

function incomeVsExpenses(asOf: Date, months: number, transactions: Array<{ occurredOn: Date; type: string; amountMinor: bigint }>) {
  const from = addMonthsNoOverflow(startOfMonth(asOf), -(months - 1));
  const buckets = new Map<string, { month: string; label: string; incomeMinor: bigint; expensesMinor: bigint }>();

  for (let index = 0; index < months; index++) {
    const month = addMonthsNoOverflow(from, index);
    const key = dateKey(month).slice(0, 7);
    buckets.set(key, {
      month: key,
      label: new Intl.DateTimeFormat("en-ZA", { month: "short", timeZone: "UTC" }).format(month),
      incomeMinor: 0n,
      expensesMinor: 0n,
    });
  }

  for (const transaction of transactions) {
    const key = dateKey(transaction.occurredOn).slice(0, 7);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (transaction.type === "income" || transaction.type === "interest") {
      bucket.incomeMinor += transaction.amountMinor;
    } else {
      bucket.expensesMinor -= transaction.amountMinor;
    }
  }

  return [...buckets.values()];
}

function spendingByCategory(
  asOf: Date,
  transactions: Array<{
    amountMinor: bigint;
    category: { id: number; name: string; color: string | null; parent: { id: number; name: string; color: string | null } | null } | null;
  }>,
) {
  const groups = new Map<number, { categoryId: number; name: string; color: string; amountMinor: bigint }>();

  for (const transaction of transactions) {
    if (!transaction.category) continue;
    const root = transaction.category.parent ?? transaction.category;
    const current = groups.get(root.id) ?? {
      categoryId: root.id,
      name: root.name,
      color: root.color ?? "#64748b",
      amountMinor: 0n,
    };
    current.amountMinor -= transaction.amountMinor;
    groups.set(root.id, current);
  }

  return [...groups.values()]
    .filter((group) => group.amountMinor > 0n)
    .sort((a, b) => Number(b.amountMinor - a.amountMinor));
}

/**
 * What went out this month: spending, plus money paid to accounts this app doesn't track.
 *
 * Expenses and fees are the spending. A transfer out counts too when the money doesn't
 * land in another of your accounts here, such as a payment to an account at another
 * bank: it has left your money just like a purchase. A move between your own accounts
 * (cheque to savings, a TFSA, the card) shows as a transfer in on the other account,
 * and is not spending. Card and debt repayments stay out even before the other side
 * comes in, because their purchases are already counted.
 *
 * Whether a payment counts against the budget is a separate choice, so one left out
 * of the budget still counts here.
 */
export function monthOutgoings(
  transactions: Array<{
    type: string;
    amountMinor: bigint;
    accountId: number;
    occurredOn: Date;
    category: { slug: string } | null;
  }>,
  transfersIn: Array<{ amountMinor: bigint; accountId: number; occurredOn: Date }>,
): { spentMinor: bigint; paidOutMinor: bigint } {
  let spent = 0n;
  let paidOut = 0n;
  const unmatched = [...transfersIn];

  for (const transaction of transactions) {
    if (transaction.type === "expense" || transaction.type === "fee") {
      spent -= transaction.amountMinor;
      continue;
    }
    if (transaction.type !== "transfer" || transaction.amountMinor >= 0n) continue;
    if (transaction.category && transferCategorySlugs.has(transaction.category.slug)) continue;

    // Each transfer in pairs with one transfer out, the nearest in date, so two equal
    // payments on one day can't both be explained by a single arrival.
    let match = -1;
    let gap = Infinity;
    unmatched.forEach((arrival, index) => {
      const days = Math.abs(daysUntil(transaction.occurredOn, arrival.occurredOn));
      if (
        arrival.accountId !== transaction.accountId
        && arrival.amountMinor === -transaction.amountMinor
        && days <= ownTransferDays
        && days < gap
      ) {
        match = index;
        gap = days;
      }
    });

    if (match >= 0) unmatched.splice(match, 1);
    else paidOut -= transaction.amountMinor;
  }

  // Refunds can outweigh a quiet month's spending; that is not negative spending.
  return { spentMinor: spent < 0n ? 0n : spent, paidOutMinor: paidOut };
}

export async function getDashboardData(asOf?: Date) {
  await connection();
  const today = startOfDay(asOf ?? new Date());
  const monthStart = startOfMonth(today);
  const monthEnd = endOfMonth(today);
  const accounts = await prisma.account.findMany({
    where: { isActive: true, deletedAt: null },
    include: { savingsDetails: true, creditCardDetails: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const chequeIds = accounts
    .filter((account) => account.type === "cheque")
    .map((account) => account.id);
  const outlookEnd = addDaysLocal(today, 29);
  const forecastTo = monthEnd > outlookEnd ? monthEnd : outlookEnd;
  const budgetPromise = getBudgetSummary(today);
  const [
    settings,
    balances,
    mtdTransactions,
    mtdTransfersIn,
    incomeExpectedAggregate,
    budget,
    forecast,
    trailingTransactions,
    chartTransactions,
    spendingTransactions,
    netWorthChart,
    taxRule,
    goals,
  ] = await Promise.all([
    prisma.setting.findFirst(),
    accountBalances(accounts, today),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: monthStart, lte: today },
        excludeFromReports: false,
      },
      select: {
        type: true,
        amountMinor: true,
        accountId: true,
        occurredOn: true,
        category: { select: { slug: true } },
      },
      orderBy: [{ occurredOn: "asc" }, { id: "asc" }],
    }),
    // Money arriving in your own accounts, a few days either side of the month, to tell
    // moves between them apart from payments to someone else.
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        type: "transfer",
        amountMinor: { gt: 0n },
        occurredOn: { gte: addDaysLocal(monthStart, -ownTransferDays), lte: addDaysLocal(today, ownTransferDays) },
      },
      select: { amountMinor: true, accountId: true, occurredOn: true },
    }),
    // Only income you still have counts. Without this an income that was switched
    // off, or one left behind by an earlier payslip, kept inflating the month's
    // expected figure.
    prisma.incomeOccurrence.aggregate({
      where: {
        expectedDate: { gte: monthStart, lte: monthEnd },
        incomeSource: { isActive: true },
      },
      _sum: { expectedAmountMinor: true },
    }),
    budgetPromise,
    buildForecast(monthStart, forecastTo, today),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: addMonthsNoOverflow(monthStart, -3), lt: monthStart },
        excludeFromReports: false,
        type: { in: ["income", "interest", "expense", "fee"] },
      },
      select: { type: true, amountMinor: true },
    }),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: addMonthsNoOverflow(monthStart, -5), lte: today },
        excludeFromReports: false,
        type: { in: ["income", "interest", "expense", "fee"] },
      },
      select: { occurredOn: true, type: true, amountMinor: true },
    }),
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: { in: [...countedStatuses] },
        occurredOn: { gte: monthStart, lte: today },
        type: { in: ["expense", "fee"] },
        excludeFromReports: false,
        categoryId: { not: null },
      },
      include: { category: { include: { parent: true } } },
    }),
    netWorthHistory(accounts, today, 12),
    prisma.taxYearRule.findFirst({
      where: { startsOn: { lte: today }, endsOn: { gte: today } },
    }),
    prisma.goal.findMany({
      where: { status: "active", deletedAt: null },
      include: { account: true, category: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  const outlookFromKey = dateKey(today);
  const outlookToKey = dateKey(outlookEnd);
  const outlookDaily = forecast.daily.filter(
    (day) => day.date >= outlookFromKey && day.date <= outlookToKey,
  );
  const currency = settings?.currency ?? "ZAR";
  const sumType = (types: string[]) =>
    sum(
      accounts
        .filter((account) => types.includes(account.type))
        .map((account) => balances.get(account.id) ?? 0n),
    );

  const bankBalance = sumType(["cheque", "cash"]);
  let liquidAssets = 0n;

  for (const account of accounts) {
    const balance = balances.get(account.id) ?? 0n;
    const spendableType = account.type === "cheque" || account.type === "cash";
    const liquidType = spendableType || account.type === "savings";
    if (!liquidType && account.type !== "investment") continue;

    if (account.isReserved) continue;
    if (liquidType) liquidAssets += balance;
  }

  const savings = sumType(["savings"]);
  const investments = sumType(["investment"]);
  // Liabilities only count what is actually owed. A credit card paid beyond its
  // balance sits in credit: that money belongs to you, so it is an asset, never a
  // negative liability (which used to render as a negative "outstanding" amount).
  let owedLiabilities = 0n;
  let creditCardOwed = 0n;
  let creditCardCredit = 0n;

  for (const account of accounts) {
    if (!isDebtAccount(account.type)) continue;
    const balance = balances.get(account.id) ?? 0n;
    owedLiabilities += owedMinor(balance);
    if (account.type === "credit_card") {
      creditCardOwed += owedMinor(balance);
      creditCardCredit += inCreditMinor(balance);
    }
  }

  // Everything you owe, on every card and loan. Spendable now takes all of it off your
  // cash, whether or not an account counts towards net worth.
  const liabilities = owedLiabilities;
  const creditCardOutstanding = creditCardOwed;
  // Net worth, and the assets and liabilities shown under it, leave out any account
  // marked not to count. They used to add up every account, so unticking one changed
  // nothing.
  const netWorth = netWorthTotals(accounts, balances);

  const incomeReceivedRaw = sum(
    mtdTransactions
      .filter((transaction) => transaction.type === "income" || transaction.type === "interest")
      .map((transaction) => transaction.amountMinor),
  );
  const outgoings = monthOutgoings(mtdTransactions, mtdTransfersIn);
  const incomeReceived = incomeReceivedRaw < 0n ? 0n : incomeReceivedRaw;
  const incomeExpected = incomeExpectedAggregate._sum.expectedAmountMinor ?? 0n;
  // Pay already received for a day still to come, such as a salary paid early. Asked
  // for only now, because building the forecast is what ties landed pay to it.
  const paidAhead = await prisma.incomeOccurrence.findMany({
    where: {
      status: "received",
      incomeSource: { isActive: true },
      OR: [{ expectedDate: { gte: today } }, { scheduledDate: { gte: today } }],
    },
    select: {
      expectedDate: true,
      scheduledDate: true,
      incomeSource: { select: { kind: true, category: { select: { slug: true } } } },
    },
  });
  const payday = nextPayday(
    forecast.events,
    today,
    (from) => nextPaydayDetails(from, settings?.paydayDay ?? 25),
    paidAhead,
  );
  const committedUpcoming = forecastOutflows(forecast.events, today, outlookEnd, chequeIds, "committed");
  const inferredUpcoming = forecastOutflows(forecast.events, today, outlookEnd, chequeIds, "inferred");
  /**
   * Spendable now: liquid money less what is owed.
   *
   * Liquid is cash and savings not set aside as reserved; what is owed is the balance
   * on cards and loans — money already spent that the liquid has to cover. Both are the
   * figures the net worth panel shows, so the card can be checked against it.
   *
   * It used to subtract only card repayments forecast in the next 30 days, which a card
   * with nothing scheduled does not produce, so it came out as the cash balance alone.
   */
  const discretionary = liquidAssets - liabilities;

  // Days the month's remaining budget has to cover, counting today.
  const budgetDaysLeft = daysUntil(today, monthEnd) + 1;
  const trailingIncome = sum(
    trailingTransactions
      .filter((transaction) => transaction.type === "income" || transaction.type === "interest")
      .map((transaction) => transaction.amountMinor),
  );
  const trailingSpending = -sum(
    trailingTransactions
      .filter((transaction) => transaction.type === "expense" || transaction.type === "fee")
      .map((transaction) => transaction.amountMinor),
  );
  const savingsRate = trailingIncome > 0n
    ? Math.round(Number((trailingIncome - trailingSpending < 0n ? 0n : trailingIncome - trailingSpending) * 10000n) / Number(trailingIncome)) / 10000
    : null;

  const tfsaAccounts = accounts.filter((account) =>
    account.savingsDetails.some((detail) => detail.productType === "tfsa"),
  );
  let tfsa: {
    taxYear: string;
    taxYearStartsOn: Date;
    taxYearEndsOn: Date;
    annualContributionsMinor: bigint;
    annualLimitMinor: bigint;
    annualRemainingMinor: bigint;
    lifetimeContributionsMinor: bigint;
    lifetimeLimitMinor: bigint;
    lifetimeRemainingMinor: bigint;
  } | null = null;

  if (tfsaAccounts.length > 0 && taxRule) {
    const ids = tfsaAccounts.map((account) => account.id);
    const annualAggregate = await prisma.transaction.aggregate({
      where: {
        deletedAt: null,
        type: "transfer",
        accountId: { in: ids },
        amountMinor: { gt: 0n },
        occurredOn: { gte: taxRule.startsOn, lte: today },
      },
      _sum: { amountMinor: true },
    });
    const lifetimeAggregate = await prisma.transaction.aggregate({
      where: {
        deletedAt: null,
        type: "transfer",
        accountId: { in: ids },
        amountMinor: { gt: 0n },
      },
      _sum: { amountMinor: true },
    });
    const annual = annualAggregate._sum.amountMinor ?? 0n;
    const lifetime = lifetimeAggregate._sum.amountMinor ?? 0n;
    tfsa = {
      taxYear: taxRule.label,
      taxYearStartsOn: taxRule.startsOn,
      taxYearEndsOn: taxRule.endsOn,
      annualContributionsMinor: annual,
      annualLimitMinor: taxRule.tfsaAnnualLimitMinor,
      annualRemainingMinor: taxRule.tfsaAnnualLimitMinor > annual ? taxRule.tfsaAnnualLimitMinor - annual : 0n,
      lifetimeContributionsMinor: lifetime,
      lifetimeLimitMinor: taxRule.tfsaLifetimeLimitMinor,
      lifetimeRemainingMinor: taxRule.tfsaLifetimeLimitMinor > lifetime ? taxRule.tfsaLifetimeLimitMinor - lifetime : 0n,
    };
  }

  const alerts: Array<{ type: string; severity: string; date: string; message: string }> = [
    ...forecast.alerts.filter((alert) => alert.date >= outlookFromKey),
  ];
  if (budget && budget.remainingMinor < 0n) {
    alerts.push({
      type: "budget_overspend",
      severity: "warning",
      date: dateKey(today),
      message: `You are ${moneyMessage(-budget.remainingMinor, currency)} over budget this month.`,
    });
  }
  for (const account of accounts) {
    const detail = account.creditCardDetails[0];
    if (!detail || detail.creditLimitMinor <= 0n) continue;
    const outstanding = owedMinor(balances.get(account.id) ?? 0n);
    const utilisation = Number(outstanding) / Number(detail.creditLimitMinor);
    if (utilisation >= 0.4) {
      alerts.push({
        type: "credit_card_utilisation",
        severity: utilisation >= 0.75 ? "danger" : "warning",
        date: dateKey(today),
        message: `${account.name} is ${Math.round(utilisation * 100)}% utilised.`,
      });
    }
  }
  if (incomeExpected > incomeReceived) {
    alerts.push({
      type: "income_pending",
      severity: "info",
      date: dateKey(payday.date),
      message: `${moneyMessage(incomeExpected - incomeReceived, currency)} of expected income has not been received yet.`,
    });
  }

  const transformedGoals = goals.map((goal) => {
    const current = goal.account ? balances.get(goal.account.id) ?? 0n : goal.currentMinor;
    const remaining = goal.targetMinor > current ? goal.targetMinor - current : 0n;
    return {
      id: goal.id,
      name: goal.name,
      targetMinor: goal.targetMinor,
      currentMinor: current,
      remainingMinor: remaining,
      progress: goal.targetMinor > 0n ? Number(current * 100n) / Number(goal.targetMinor) : 0,
      targetDate: goal.targetDate,
      monthlyContributionMinor: goal.monthlyContributionMinor,
      status: goal.status,
      category: goal.category?.name ?? null,
    };
  });

  return {
    asOf: today,
    currency,
    locale: settings?.locale ?? "en_ZA",
    demoMode: settings?.demoMode ?? false,
    period: {
      from: monthStart,
      to: monthEnd,
      label: new Intl.DateTimeFormat("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" }).format(monthStart),
    },
    payday: {
      date: payday.date,
      daysUntil: daysUntil(today, payday.date),
      nominalDate: payday.nominalDate,
      adjusted: payday.adjusted,
      reason: payday.reason,
    },
    kpis: {
      bankBalanceMinor: bankBalance,
      liquidMinor: liquidAssets,
      cashMinor: bankBalance,
      savingsMinor: savings,
      investmentsMinor: investments,
      totalAssetsMinor: netWorth.assetsMinor,
      creditCardOutstandingMinor: creditCardOutstanding,
      creditCardCreditMinor: creditCardCredit,
      totalLiabilitiesMinor: netWorth.liabilitiesMinor,
      owedMinor: liabilities,
      netWorthMinor: netWorth.netWorthMinor,
      incomeExpectedMinor: incomeExpected,
      incomeReceivedMinor: incomeReceived,
      expensesMinor: outgoings.spentMinor + outgoings.paidOutMinor,
      committedUpcomingMinor: committedUpcoming,
      inferredUpcomingMinor: inferredUpcoming,
      budgetRemainingMinor: budget?.remainingMinor ?? null,
      budgetAvailableMinor: budget?.remainingAfterCommittedMinor ?? null,
      discretionaryMinor: discretionary,
      budgetDaysLeft,
      savingsRate,
      projected30dMainMinor: outlookDaily.length > 0
        ? outlookDaily[outlookDaily.length - 1].main_balance_minor
        : forecast.ending_main_minor,
      projected30dLiquidMinor: outlookDaily.length > 0
        ? outlookDaily[outlookDaily.length - 1].liquid_balance_minor
        : null,
    },
    budget,
    charts: {
      incomeVsExpenses: incomeVsExpenses(today, 6, chartTransactions),
      spendingByCategory: spendingByCategory(today, spendingTransactions),
      netWorth: netWorthChart,
    },
    upcoming: forecast.events
      .filter((event) => event.date >= outlookFromKey && event.date <= outlookToKey && event.amount_minor !== 0)
      .map((event) => ({
        date: fromDateKey(event.date),
        daysUntil: daysUntil(today, fromDateKey(event.date)),
        title: event.title,
        kind: event.kind,
        direction: event.amount_minor < 0 ? "out" : "in",
        amountMinor: BigInt(Math.abs(event.amount_minor)),
        account: event.account_name,
        category: event.category,
        categoryColor: event.category_color,
        status: event.status,
        confirmed: event.confirmed,
        dueOn: event.due_on ? fromDateKey(event.due_on) : null,
      })),
    accounts: accounts.map((account) => {
      const balance = balances.get(account.id) ?? 0n;
      const outstanding = account.type === "credit_card" ? owedMinor(balance) : 0n;
      const limit = account.creditCardDetails[0]?.creditLimitMinor ?? null;
      return {
        id: account.id,
        name: account.name,
        type: account.type,
        subtype: account.subtype,
        institution: account.institution,
        currency: account.currency,
        isReserved: account.isReserved,
        balanceMinor: balance,
        outstandingMinor: outstanding,
        availableCreditMinor: limit !== null && limit > outstanding ? limit - outstanding : null,
        creditLimitMinor: limit,
        color: (account.metadata as { color?: string } | null)?.color ?? null,
        savingsProduct: account.savingsDetails[0]?.productType ?? null,
      };
    }),
    goals: transformedGoals,
    tfsa,
    alerts,
  };
}

function addDaysLocal(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}
