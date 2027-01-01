import { CreditCard, Gauge, Percent, PieChart, Receipt, Wallet } from 'lucide-react'
import { getDashboardSummary, getGoals } from '@/lib/finance/overview'
import { formatDate, formatMoney, formatRate, relativeDay } from '@/lib/finance/format'
import { AccountsPanel } from '@/components/dashboard/accounts-panel'
import { AlertsPanel } from '@/components/dashboard/alerts-panel'
import { BudgetUpcomingRow } from '@/components/dashboard/budget-upcoming-row'
import { CashFlowPanel } from '@/components/dashboard/cash-flow-panel'
import { GoalsPanel } from '@/components/dashboard/goals-panel'
import { KpiCard } from '@/components/dashboard/kpi-card'
import { NetWorthPanel } from '@/components/dashboard/net-worth-panel'
import { SpendingPanel } from '@/components/dashboard/spending-panel'
import { TfsaPanel } from '@/components/dashboard/tfsa-panel'
import { Badge } from '@/components/ui/badge'
import { getCurrentUser } from '@/lib/auth'

export default async function DashboardPage() {
  await getCurrentUser()
  const [dashboard, goals] = await Promise.all([getDashboardSummary(), getGoals()])
  const { kpis, charts, budget, upcoming, accounts, tfsa, alerts, payday, period } = dashboard
  const budgetAvailable = kpis.budget_available_minor ?? 0
  const daysLeft = Math.max(1, kpis.budget_days_left)
  const perDay = Math.floor(budgetAvailable / daysLeft)
  const month = period.label.split(' ')[0]
  const dayWord = daysLeft === 1 ? 'day' : 'days'
  // A month with no plan has nothing to spread out, which is not the same as having
  // spent it all.
  const budgetHint = kpis.budget_available_minor === null
    ? `No budget set for ${month} yet`
    : budgetAvailable > 0
      ? `${daysLeft} ${dayWord} left in ${month} — about ${formatMoney(perDay)} a day`
      : `${daysLeft} ${dayWord} left in ${month}, and the budget is already spent`
  const spendableBreakdown = kpis.owed_minor > 0
    ? `${formatMoney(kpis.liquid_minor)} liquid − ${formatMoney(kpis.owed_minor)} owed`
    : `${formatMoney(kpis.liquid_minor)} liquid · nothing owed`
  // Against the budget before commitments, since this money still has to pay those too.
  const budgetLeft = kpis.budget_remaining_minor ?? 0
  const overBudgetLeft = kpis.discretionary_minor - budgetLeft
  const spendableVersusBudget = budgetLeft > 0
    ? `${overBudgetLeft === 0 ? 'The same as' : `${formatMoney(Math.abs(overBudgetLeft))} ${overBudgetLeft > 0 ? 'more' : 'less'} than`} the ${formatMoney(budgetLeft)} left in your budget`
    : null
  const spendableCards = [
    {
      value: kpis.discretionary_minor,
      node: (
        <KpiCard
          key="spendable"
          label="Spendable now"
          value={formatMoney(kpis.discretionary_minor)}
          hint={
            <>
              Liquid money less what you owe on cards and loans
              {spendableVersusBudget ? <span className="mt-1 block tnum">{spendableVersusBudget}</span> : null}
            </>
          }
          icon={Gauge}
          tone={kpis.discretionary_minor < 0 ? 'terracotta' : 'emerald'}
          footerClassName="pt-2"
          badge={<Badge tone="neutral">{spendableBreakdown}</Badge>}
        />
      ),
    },
    {
      value: budgetAvailable,
      node: (
        <KpiCard
          key="budget"
          label="Budget spendable"
          value={formatMoney(budgetAvailable)}
          hint={budgetHint}
          icon={PieChart}
          tone={budgetAvailable < 0 ? 'terracotta' : 'emerald'}
          footerClassName="pt-2"
          badge={
            <Badge tone="neutral">
              {formatMoney(kpis.budget_remaining_minor ?? 0, { decimals: 0 })} before commitments
            </Badge>
          }
        />
      ),
    },
  ].sort((left, right) => left.value - right.value)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="emerald">{period.label}</Badge>
        <Badge tone="neutral">
          Payday {relativeDay(payday.next_date)}
          {/* The amount is this month's. Once payday is next month it would read as the next pay. */}
          {payday.next_date <= period.to ? ` · ${formatMoney(kpis.income_expected_minor)} expected` : null}
        </Badge>
        {payday.adjusted ? (
          <Badge tone="ochre">
            Shifted from {formatDate(payday.nominal_date, 'd MMM')} for{' '}
            {payday.reason === 'weekend' ? 'the weekend' : 'a public holiday'}
          </Badge>
        ) : null}
        <Badge tone="slate">Data as of {formatDate(dashboard.as_of)}</Badge>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="h-full xl:col-span-2">
          <NetWorthPanel kpis={kpis} series={charts.net_worth} asOf={dashboard.as_of} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          {spendableCards.map(({ node }) => node)}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Income received"
          value={formatMoney(kpis.income_received_minor)}
          hint={`of ${formatMoney(kpis.income_expected_minor)} expected`}
          icon={Wallet}
          tone="emerald"
        />
        <KpiCard
          label="Expenses this month"
          value={formatMoney(kpis.expenses_minor)}
          hint={`${period.label} to date`}
          icon={Receipt}
          tone="ochre"
        />
        <KpiCard
          label="Savings rate"
          value={kpis.savings_rate === null ? '—' : formatRate(kpis.savings_rate)}
          hint="Trailing 3 complete months"
          icon={Percent}
          tone="slate"
        />
        <KpiCard
          label="Credit card"
          value={
            kpis.credit_card_outstanding_minor > 0
              ? formatMoney(kpis.credit_card_outstanding_minor)
              : kpis.credit_card_credit_minor > 0
                ? `+${formatMoney(kpis.credit_card_credit_minor, { decimals: 2 })}`
                : formatMoney(0)
          }
          hint={
            kpis.credit_card_outstanding_minor > 0
              ? 'Current outstanding balance'
              : kpis.credit_card_credit_minor > 0
                ? 'In credit — nothing owed'
                : 'Nothing owed'
          }
          icon={CreditCard}
          tone={kpis.credit_card_outstanding_minor > 0 ? 'terracotta' : 'emerald'}
        />
      </div>

      <AlertsPanel alerts={alerts} />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="h-full xl:col-span-2">
          <CashFlowPanel data={charts.income_vs_expenses} />
        </div>
        <SpendingPanel data={charts.spending_by_category} />
      </div>

      <BudgetUpcomingRow budget={budget} upcoming={upcoming} />

      <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
        <AccountsPanel accounts={accounts} />
        <GoalsPanel goals={goals} />
        <TfsaPanel taxYear={tfsa} />
      </div>
    </div>
  )
}
