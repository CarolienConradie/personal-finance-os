import "server-only";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { getDashboardData } from "@/lib/dashboard";
import { dateKey } from "@/lib/dates";
import type {
  AccountSummary,
  BudgetLine,
  BudgetSummary,
  DashboardData,
  Goal,
  IncomeVsExpensesPoint,
  NetWorthPoint,
  SavingsData,
  SavingsGrowthPoint,
  SettingsData,
  SpendingCategory,
  UpcomingPayment,
} from "@/lib/legacy/api";

function toMoney(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

function toMoneyOrNull(value: bigint | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === "bigint" ? Number(value) : value;
}

function toDateString(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return dateKey(value);
}

function toDateStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return toDateString(value);
}

function titleCase(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function savingsProductLabel(productType: string | null | undefined): string {
  if (!productType) return "";
  const labels: Record<string, string> = {
    tfsa: "Tax-Free Savings",
    fixed_deposit: "Fixed Deposit",
    notice: "Notice Deposit",
    money_market: "Money Market",
    easy_access: "Easy Access",
  };
  return labels[productType] ?? titleCase(productType);
}

function mapBudget(budget: Awaited<ReturnType<typeof getDashboardData>>["budget"]): BudgetSummary | null {
  if (!budget) return null;
  const lines: BudgetLine[] = budget.lines.map((line) => ({
    id: line.id,
    category_id: line.categoryId,
    category: line.category,
    slug: line.slug,
    type: line.type,
    group: line.group,
    color: line.color ?? "#64748b",
    planned_minor: toMoney(line.plannedMinor),
    actual_minor: toMoney(line.actualMinor),
    remaining_minor: toMoney(line.remainingMinor),
    percent: line.percent,
    prior_month_planned_minor: null,
    prior_month_spent_minor: null,
    prior_month_variance_minor: null,
    prior_month_plan_from: null,
  }));
  return {
    id: budget.id,
    name: budget.name,
    period_start: toDateString(budget.periodStart),
    period_end: toDateString(budget.periodEnd),
    plan_from: budget.planFrom,
    planned_minor: toMoney(budget.plannedMinor),
    actual_minor: toMoney(budget.actualMinor),
    remaining_minor: toMoney(budget.remainingMinor),
    committed_minor: toMoney(budget.committedMinor),
    remaining_after_committed_minor: toMoney(budget.remainingAfterCommittedMinor),
    unbudgeted_minor: toMoney(budget.unbudgetedMinor),
    lines,
  };
}

export async function getLegacyDashboardData(): Promise<DashboardData> {
  await connection();
  const data = await getDashboardData();

  const income_vs_expenses: IncomeVsExpensesPoint[] = data.charts.incomeVsExpenses.map((point) => ({
    month: point.month,
    label: point.label,
    income_minor: toMoney(point.incomeMinor),
    expenses_minor: toMoney(point.expensesMinor),
  }));

  const spending_by_category: SpendingCategory[] = data.charts.spendingByCategory.map((item) => ({
    category_id: item.categoryId,
    name: item.name,
    color: item.color,
    amount_minor: toMoney(item.amountMinor),
  }));

  const net_worth: NetWorthPoint[] = data.charts.netWorth.map((point) => ({
    month: point.month,
    label: point.label,
    date: toDateString(point.date),
    net_worth_minor: toMoney(point.netWorthMinor),
    assets_minor: toMoney(point.assetsMinor),
    liabilities_minor: toMoney(point.liabilitiesMinor),
    savings_minor: toMoney(point.savingsMinor),
    investments_minor: toMoney(point.investmentsMinor),
  }));

  const savings_growth: SavingsGrowthPoint[] = data.charts.netWorth.map((point) => ({
    month: point.month,
    label: point.label,
    savings_minor: toMoney(point.savingsMinor),
    investments_minor: toMoney(point.investmentsMinor),
    total_minor: toMoney(point.savingsMinor) + toMoney(point.investmentsMinor),
  }));

  const budget = mapBudget(data.budget);
  const budget_vs_actual: BudgetLine[] = budget?.lines ?? [];

  const upcoming: UpcomingPayment[] = data.upcoming.map((event) => ({
    date: toDateString(event.date),
    days_until: event.daysUntil,
    title: event.title,
    kind: event.kind,
    direction: event.direction as 'in' | 'out',
    amount_minor: toMoney(event.amountMinor),
    account: event.account ?? "",
    category: event.category,
    category_color: event.categoryColor,
    status: event.status,
    confirmed: event.confirmed,
  }));

  const accounts: AccountSummary[] = data.accounts.map((account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    type_label: titleCase(account.type),
    subtype: account.subtype,
    institution: account.institution,
    currency: account.currency,
    is_reserved: account.isReserved,
    balance_minor: toMoney(account.balanceMinor),
    outstanding_minor: toMoney(account.outstandingMinor),
    available_credit_minor: toMoneyOrNull(account.availableCreditMinor),
    credit_limit_minor: toMoneyOrNull(account.creditLimitMinor),
    color: account.color,
    savings_product: account.savingsProduct,
  }));

  return {
    as_of: toDateString(data.asOf),
    currency: data.currency,
    locale: data.locale,
    demo_mode: data.demoMode,
    period: {
      from: toDateString(data.period.from),
      to: toDateString(data.period.to),
      label: data.period.label,
    },
    payday: {
      next_date: toDateString(data.payday.date),
      days_until: data.payday.daysUntil,
      nominal_date: toDateString(data.payday.nominalDate),
      adjusted: data.payday.adjusted,
      reason: (data.payday.reason as "weekend" | "public_holiday" | null) ?? null,
    },
    kpis: {
      bank_balance_minor: toMoney(data.kpis.bankBalanceMinor),
      liquid_minor: toMoney(data.kpis.liquidMinor),
      cash_minor: toMoney(data.kpis.cashMinor),
      savings_minor: toMoney(data.kpis.savingsMinor),
      investments_minor: toMoney(data.kpis.investmentsMinor),
      total_assets_minor: toMoney(data.kpis.totalAssetsMinor),
      credit_card_outstanding_minor: toMoney(data.kpis.creditCardOutstandingMinor),
      credit_card_credit_minor: toMoney(data.kpis.creditCardCreditMinor),
      total_liabilities_minor: toMoney(data.kpis.totalLiabilitiesMinor),
      net_worth_minor: toMoney(data.kpis.netWorthMinor),
      income_expected_minor: toMoney(data.kpis.incomeExpectedMinor),
      income_received_minor: toMoney(data.kpis.incomeReceivedMinor),
      expenses_minor: toMoney(data.kpis.expensesMinor),
      expenses_paid_out_minor: toMoney(data.kpis.expensesPaidOutMinor),
      committed_upcoming_minor: toMoney(data.kpis.committedUpcomingMinor),
      inferred_upcoming_minor: toMoney(data.kpis.inferredUpcomingMinor),
      budget_remaining_minor: toMoneyOrNull(data.kpis.budgetRemainingMinor),
      budget_available_minor: toMoneyOrNull(data.kpis.budgetAvailableMinor),
      discretionary_minor: toMoney(data.kpis.discretionaryMinor),
      budget_days_left: data.kpis.budgetDaysLeft,
      savings_rate: data.kpis.savingsRate,
      projected_30d_main_minor: toMoneyOrNull(data.kpis.projected30dMainMinor),
      projected_30d_liquid_minor: toMoneyOrNull(data.kpis.projected30dLiquidMinor),
    },
    budget,
    charts: {
      income_vs_expenses,
      spending_by_category,
      net_worth,
      savings_growth,
      budget_vs_actual,
    },
    upcoming,
    accounts,
    tfsa: data.tfsa
      ? {
          tax_year: data.tfsa.taxYear,
          annual_contributions_minor: toMoney(data.tfsa.annualContributionsMinor),
          annual_limit_minor: toMoney(data.tfsa.annualLimitMinor),
          annual_remaining_minor: toMoney(data.tfsa.annualRemainingMinor),
          lifetime_contributions_minor: toMoney(data.tfsa.lifetimeContributionsMinor),
          lifetime_limit_minor: toMoney(data.tfsa.lifetimeLimitMinor),
          lifetime_remaining_minor: toMoney(data.tfsa.lifetimeRemainingMinor),
        }
      : null,
    alerts: data.alerts.map((alert) => ({
      type: alert.type,
      severity: alert.severity as "info" | "warning" | "danger",
      date: alert.date,
      message: alert.message,
    })),
  };
}

export async function getLegacyGoals(): Promise<Goal[]> {
  await connection();
  const today = new Date();
  const goals = await prisma.goal.findMany({
    where: { status: "active", deletedAt: null },
    include: { account: true, category: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const accountIds = goals
    .map((goal) => goal.accountId)
    .filter((id): id is number => id !== null);

  const balances = new Map<number, bigint>();
  if (accountIds.length > 0) {
    const accounts = await prisma.account.findMany({
      where: { id: { in: accountIds } },
      select: { id: true, openingBalanceMinor: true },
    });
    const sums = await prisma.transaction.groupBy({
      by: ["accountId"],
      where: {
        deletedAt: null,
        accountId: { in: accountIds },
        occurredOn: { lte: today },
      },
      _sum: { amountMinor: true },
    });
    const byAccount = new Map(sums.map((row) => [row.accountId, row._sum.amountMinor ?? 0n]));
    for (const account of accounts) {
      balances.set(account.id, account.openingBalanceMinor + (byAccount.get(account.id) ?? 0n));
    }
  }

  return goals.map((goal) => {
    const accountBalance = goal.accountId !== null ? balances.get(goal.accountId) ?? null : null;
    const current = accountBalance !== null ? accountBalance : goal.currentMinor;
    const target = goal.targetMinor;
    const remaining = target > current ? target - current : 0n;
    const progressPercent = target > 0n ? (Number(current) / Number(target)) * 100 : 0;
    const monthlyContribution = goal.monthlyContributionMinor;
    let requiredMonthly = 0n;
    let projectedCompletion: string | null = null;
    if (goal.targetDate) {
      const msPerMonth = 1000 * 60 * 60 * 24 * 30.4375;
      const monthsLeft = Math.max(1, Math.ceil((goal.targetDate.getTime() - today.getTime()) / msPerMonth));
      requiredMonthly = remaining > 0n ? BigInt(Math.ceil(Number(remaining) / monthsLeft)) : 0n;
      if (monthlyContribution > 0n && remaining > 0n) {
        const monthsNeeded = Math.ceil(Number(remaining) / Number(monthlyContribution));
        const projected = new Date(today);
        projected.setUTCMonth(projected.getUTCMonth() + monthsNeeded);
        projectedCompletion = toDateString(projected);
      }
    } else if (monthlyContribution > 0n && remaining > 0n) {
      const monthsNeeded = Math.ceil(Number(remaining) / Number(monthlyContribution));
      const projected = new Date(today);
      projected.setUTCMonth(projected.getUTCMonth() + monthsNeeded);
      projectedCompletion = toDateString(projected);
    }
    const onTrack =
      target > 0n && (current >= target || (monthlyContribution > 0n && monthlyContribution >= requiredMonthly));

    return {
      id: goal.id,
      name: goal.name,
      target_minor: toMoney(target),
      current_minor: toMoney(current),
      account_balance_minor: accountBalance === null ? null : toMoney(accountBalance),
      remaining_minor: toMoney(remaining),
      target_date: toDateStringOrNull(goal.targetDate),
      monthly_contribution_minor: toMoney(monthlyContribution),
      required_monthly_minor: toMoney(requiredMonthly),
      priority: goal.priority,
      status: goal.status,
      progress_percent: Math.max(0, Math.min(100, progressPercent)),
      projected_completion_date: projectedCompletion,
      on_track: onTrack,
      notes: goal.notes,
      account: goal.account ? { id: goal.account.id, name: goal.account.name } : null,
      category: goal.category
        ? { id: goal.category.id, name: goal.category.name, color: goal.category.color ?? "#64748b" }
        : null,
    };
  });
}

export async function getLegacySavings(): Promise<SavingsData> {
  await connection();
  const today = new Date();
  const accounts = await prisma.account.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      type: "savings",
    },
    include: { savingsDetails: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const balances = new Map<number, bigint>();
  if (accounts.length > 0) {
    const ids = accounts.map((account) => account.id);
    const sums = await prisma.transaction.groupBy({
      by: ["accountId"],
      where: { deletedAt: null, accountId: { in: ids }, occurredOn: { lte: today } },
      _sum: { amountMinor: true },
    });
    const byAccount = new Map(sums.map((row) => [row.accountId, row._sum.amountMinor ?? 0n]));
    for (const account of accounts) {
      balances.set(account.id, account.openingBalanceMinor + (byAccount.get(account.id) ?? 0n));
    }
  }

  const taxRule = await prisma.taxYearRule.findFirst({
    where: { startsOn: { lte: today }, endsOn: { gte: today } },
  });

  let annualContributions = 0n;
  let lifetimeContributions = 0n;
  if (taxRule) {
    const tfsaAccounts = accounts.filter((account) =>
      account.savingsDetails.some((detail) => detail.productType === "tfsa"),
    );
    const tfsaIds = tfsaAccounts.map((account) => account.id);
    if (tfsaIds.length > 0) {
      const annualAgg = await prisma.transaction.aggregate({
        where: {
          deletedAt: null,
          type: "transfer",
          accountId: { in: tfsaIds },
          amountMinor: { gt: 0n },
          occurredOn: { gte: taxRule.startsOn, lte: today },
        },
        _sum: { amountMinor: true },
      });
      const lifetimeAgg = await prisma.transaction.aggregate({
        where: {
          deletedAt: null,
          type: "transfer",
          accountId: { in: tfsaIds },
          amountMinor: { gt: 0n },
        },
        _sum: { amountMinor: true },
      });
      annualContributions = annualAgg._sum.amountMinor ?? 0n;
      lifetimeContributions = lifetimeAgg._sum.amountMinor ?? 0n;
    }
  }

  const mappedAccounts = await Promise.all(
    accounts.map(async (account) => {
      const detail = account.savingsDetails[0];
      let contributions = 0n;
      let withdrawals = 0n;
      let interest = 0n;
      if (taxRule) {
        const contributionAgg = await prisma.transaction.aggregate({
          where: {
            deletedAt: null,
            accountId: account.id,
            occurredOn: { gte: taxRule.startsOn, lte: today },
            OR: [
              { type: "transfer", amountMinor: { gt: 0n } },
              { type: "income", amountMinor: { gt: 0n } },
            ],
          },
          _sum: { amountMinor: true },
        });
        const withdrawalAgg = await prisma.transaction.aggregate({
          where: {
            deletedAt: null,
            accountId: account.id,
            occurredOn: { gte: taxRule.startsOn, lte: today },
            type: "transfer",
            amountMinor: { lt: 0n },
          },
          _sum: { amountMinor: true },
        });
        const interestAgg = await prisma.transaction.aggregate({
          where: {
            deletedAt: null,
            accountId: account.id,
            occurredOn: { gte: taxRule.startsOn, lte: today },
            type: "interest",
          },
          _sum: { amountMinor: true },
        });
        contributions = contributionAgg._sum.amountMinor ?? 0n;
        withdrawals = -(withdrawalAgg._sum.amountMinor ?? 0n);
        interest = interestAgg._sum.amountMinor ?? 0n;
      }

      const productType = detail?.productType ?? "savings";
      return {
        id: account.id,
        name: account.name,
        type: account.type,
        institution: account.institution,
        currency: account.currency,
        balance_minor: toMoney(balances.get(account.id) ?? 0n),
        color: ((account.metadata as { color?: string } | null)?.color ?? null),
        product_type: productType,
        product_type_label: savingsProductLabel(productType),
        interest_rate_bps: detail?.interestRateBps ?? 0,
        notice_days: detail?.noticeDays ?? null,
        maturity_date: toDateStringOrNull(detail?.maturityDate),
        contribution_target_minor: toMoneyOrNull(detail?.contributionTargetMinor),
        tax_year_contributions_minor: toMoney(contributions),
        tax_year_withdrawals_minor: toMoney(withdrawals),
        tax_year_interest_minor: toMoney(interest),
      };
    }),
  );

  const tax_year = taxRule
    ? {
        label: taxRule.label,
        starts_on: toDateString(taxRule.startsOn),
        ends_on: toDateString(taxRule.endsOn),
        tfsa_annual_limit_minor: toMoney(taxRule.tfsaAnnualLimitMinor),
        tfsa_annual_contributions_minor: toMoney(annualContributions),
        tfsa_annual_remaining_minor: toMoney(
          taxRule.tfsaAnnualLimitMinor > annualContributions
            ? taxRule.tfsaAnnualLimitMinor - annualContributions
            : 0n,
        ),
        tfsa_lifetime_limit_minor: toMoney(taxRule.tfsaLifetimeLimitMinor),
        tfsa_lifetime_contributions_minor: toMoney(lifetimeContributions),
        tfsa_lifetime_remaining_minor: toMoney(
          taxRule.tfsaLifetimeLimitMinor > lifetimeContributions
            ? taxRule.tfsaLifetimeLimitMinor - lifetimeContributions
            : 0n,
        ),
      }
    : null;

  return {
    accounts: mappedAccounts,
    tax_year,
  };
}

export async function getLegacySettings(): Promise<SettingsData> {
  await connection();
  const settings = await prisma.setting.findFirst();
  const today = new Date();
  const taxRule = await prisma.taxYearRule.findFirst({
    where: { startsOn: { lte: today }, endsOn: { gte: today } },
  });

  const notificationPreferences =
    settings?.notificationPreferences && typeof settings.notificationPreferences === "object" && !Array.isArray(settings.notificationPreferences)
      ? (settings.notificationPreferences as Record<string, boolean>)
      : {};

  return {
    currency: settings?.currency ?? "ZAR",
    locale: settings?.locale ?? "en_ZA",
    timezone: settings?.timezone ?? "Africa/Johannesburg",
    financial_year_start_month: settings?.financialYearStartMonth ?? 3,
    tax_year_start_month: settings?.taxYearStartMonth ?? 3,
    payday_day: settings?.paydayDay ?? 25,
    week_starts_on: settings?.weekStartsOn ?? 1,
    savings_goal_minor:
      settings?.savingsGoalMinor === null || settings?.savingsGoalMinor === undefined
        ? null
        : toMoney(settings.savingsGoalMinor),
    demo_mode: settings?.demoMode ?? false,
    notification_preferences: notificationPreferences,
    tax_year: taxRule
      ? {
          label: taxRule.label,
          starts_on: toDateString(taxRule.startsOn),
          ends_on: toDateString(taxRule.endsOn),
          tfsa_annual_limit_minor: toMoney(taxRule.tfsaAnnualLimitMinor),
          tfsa_lifetime_limit_minor: toMoney(taxRule.tfsaLifetimeLimitMinor),
        }
      : null,
  };
}
