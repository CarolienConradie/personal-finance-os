'use client'

import { useQuery } from '@tanstack/react-query'
import { CalendarRange, PieChart, Sparkles } from 'lucide-react'
import { BudgetEditorDialog } from '@/components/budget/budget-editor-dialog'
import { BudgetUsagePanel } from '@/components/budget/budget-usage-panel'
import { MerchantCategoryList } from '@/components/budget/merchant-category-list'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Progress } from '@/components/ui/progress'
import BudgetLoading from '@/app/(app)/budget/loading'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/finance/api'
import { BUDGET_GROUPS, budgetEnvelopeExplanation, budgetGroupForSlug } from '@/lib/finance/budget-groups'
import { formatDate, formatMoney, formatPercent } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'

function LastMonthSpend({ spent, budgeted }: { spent: number; budgeted: number | null }) {
  return (
    <>
      <span className="font-medium text-ink">{formatMoney(spent)} spent</span>
      {budgeted === null ? ', no budget set' : ` of ${formatMoney(budgeted)} budgeted`}
    </>
  )
}

export function BudgetPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['budget'],
    queryFn: () => api.budget(),
  })
  const budget = data?.data

  const suggestionQuery = useQuery({
    queryKey: ['budget-suggestion'],
    queryFn: () => api.budgetSuggestion(),
    enabled: Boolean(budget),
  })
  const usageQuery = useQuery({
    // Under 'budget' so that whatever refreshes the budget refreshes its chart too.
    queryKey: ['budget', 'usage'],
    queryFn: () => api.budgetUsage(),
    enabled: Boolean(budget),
  })
  const suggestion = suggestionQuery.data?.data
  const lastMonth = usageQuery.data?.data.at(-2)
  const plannedSpend = budget?.lines.reduce((total, line) => total + line.planned_minor, 0) ?? 0
  const plannedSaving = (suggestion?.income_minor ?? 0) - plannedSpend
  const savingsDelta = plannedSaving - (suggestion?.savings_goal_minor ?? 0)

  const groups = BUDGET_GROUPS.map((group) => ({
    ...group,
    lines: (budget?.lines ?? []).filter((line) => budgetGroupForSlug(line.slug) === group.id),
  })).filter((group) => group.lines.length > 0)

  if (isLoading) {
    return <BudgetLoading />
  }

  if (isError) {
    return (
      <Card>
        <EmptyState title="Could not load the budget" description="Check that the API is running." />
      </Card>
    )
  }

  if (!budget) {
    return (
      <div className="space-y-4">
        <Card>
          <EmptyState
            icon={<PieChart className="size-5" />}
            title="No budget for this month"
            description="Create a plan to track spending against your intentions."
            action={<BudgetEditorDialog budget={null} />}
          />
        </Card>
        <MerchantCategoryList />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="grid grid-cols-2 gap-6 bg-forest px-6 py-7 text-white sm:grid-cols-4">
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">Planned</p>
            <p className="mt-2 font-display text-[2.4rem] leading-none tnum">{formatMoney(budget.planned_minor)}</p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">Spent</p>
            <p className="mt-2 font-display text-[2.4rem] leading-none tnum">{formatMoney(budget.actual_minor)}</p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">Left</p>
            <p
              className={cn(
                'mt-2 font-display text-[2.4rem] leading-none tnum',
                budget.remaining_minor < 0 ? 'text-[#f0b5a9]' : 'text-[#b7d7bd]',
              )}
            >
              {formatMoney(budget.remaining_minor)}
            </p>
          </div>
          <div>
            <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">After commitments</p>
            <p
              className={cn(
                'mt-2 font-display text-[2.4rem] leading-none tnum',
                budget.remaining_after_committed_minor < 0 ? 'text-[#f0b5a9]' : 'text-[#b7d7bd]',
              )}
            >
              {formatMoney(budget.remaining_after_committed_minor)}
            </p>
            <p className="mt-1 text-[0.68rem] text-white/50 tnum">
              {formatMoney(budget.committed_minor)} committed
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <p className="font-medium text-ink">{budget.name}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
              <CalendarRange className="size-3.5" />
              {formatDate(budget.period_start)} – {formatDate(budget.period_end)}
            </p>
            {budget.plan_from ? (
              <p className="mt-1.5 text-xs text-ink-muted">
                Using {formatDate(`${budget.plan_from}-01`, 'MMMM')}&rsquo;s plan until you save one for{' '}
                {formatDate(budget.period_start, 'MMMM')}. Editing it saves a new plan for{' '}
                {formatDate(budget.period_start, 'MMMM')} only.
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {budget.unbudgeted_minor > 0 ? (
              <Badge tone="ochre">{formatMoney(budget.unbudgeted_minor)} outside plan</Badge>
            ) : (
              <Badge tone="emerald">Everything categorised</Badge>
            )}
            <Badge tone="neutral">{budget.lines.length} envelopes</Badge>
            <BudgetEditorDialog budget={budget} />
          </div>
        </div>
      </Card>

      {usageQuery.isLoading ? (
        <Card>
          <CardHeader title="Budget usage" subtitle="This month and previous months, measured against your monthly plan" />
          <CardContent className="pt-2">
            <Skeleton className="h-[260px] w-full" />
          </CardContent>
        </Card>
      ) : usageQuery.data?.data.length ? (
        <BudgetUsagePanel data={usageQuery.data.data} />
      ) : null}

      <Card>
        <CardHeader
          title="Savings-first check"
          subtitle="Your own history, with this month excluded so a part-month cannot skew the plan."
          action={<Sparkles className="size-5 text-emerald" />}
        />
        <CardContent>
          {suggestionQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : suggestion ? (
            <>
              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Average payslip</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.income_minor)}</p>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Savings goal</p>
                    {suggestion.savings_goal_is_custom ? <Badge tone="neutral">Custom</Badge> : null}
                  </div>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.savings_goal_minor)}</p>
                </div>
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Available to budget</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.available_minor)}</p>
                </div>
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Planned saving</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(plannedSaving)}</p>
                  <p
                    className={cn(
                      'mt-1 text-[0.65rem] tnum',
                      savingsDelta >= 0 ? 'text-emerald' : 'text-terracotta',
                    )}
                  >
                    {formatMoney(Math.abs(savingsDelta))} {savingsDelta >= 0 ? 'above goal' : 'below goal'}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-ink-muted">
                Based on {suggestion.basis_label} plus a {suggestion.buffer_percent}% buffer. Savings defaults to 20% of your
                average payslip. Other deposits and interest are excluded.
              </p>
            </>
          ) : (
            <p className="text-sm text-ink-muted">No completed months are available for a suggestion yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Envelopes" subtitle="Budget roots roll up their child categories" />
        <CardContent>
          {lastMonth ? (
            <div className="mb-6 flex flex-wrap justify-between gap-x-3 gap-y-1 rounded-xl bg-surface-muted px-4 py-3 text-sm text-ink-muted">
              <span>Last month in total</span>
              <span className="tnum">
                <LastMonthSpend spent={lastMonth.actual_minor} budgeted={lastMonth.planned_minor} />
              </span>
            </div>
          ) : null}
          <div className="space-y-7">
            {groups.map((group) => (
              <div key={group.id}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p
                    className="cursor-help text-[0.7rem] font-medium uppercase tracking-[0.14em] text-ink-muted/75 decoration-dotted underline-offset-4 hover:underline"
                    title={group.description}
                  >
                    {group.label}
                  </p>
                  <p className="text-xs text-ink-muted tnum">
                    {formatMoney(group.lines.reduce((total, line) => total + line.planned_minor, 0))} planned
                  </p>
                </div>
                <div className="space-y-5">
                  {group.lines.map((line) => {
                    const tone = line.percent > 100 ? 'terracotta' : line.percent > 80 ? 'ochre' : 'emerald'

                    return (
                      <div key={line.id} title={budgetEnvelopeExplanation(line.slug)}>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="size-2.5 rounded-full" style={{ backgroundColor: line.color }} />
                            <p className="cursor-help font-medium text-ink decoration-dotted underline-offset-4 hover:underline">
                              {line.category}
                            </p>
                            <Badge tone={line.remaining_minor < 0 ? 'terracotta' : 'neutral'}>
                              {formatPercent(line.percent, 1)} used
                            </Badge>
                          </div>
                          <p className="text-sm text-ink-muted tnum">
                            {formatMoney(line.actual_minor)} of {formatMoney(line.planned_minor)}
                          </p>
                        </div>

                        <div className="mt-2">
                          <Progress value={line.percent} tone={tone} trackClassName="h-2.5" />
                        </div>

                        <div className="mt-1.5 flex justify-between gap-3 text-xs text-ink-muted">
                          <span>{formatMoney(line.remaining_minor)} remaining</span>
                          {line.prior_month_spent_minor === null ? (
                            <span>No prior month comparison</span>
                          ) : (
                            <span
                              className="text-right tnum"
                              title={
                                line.prior_month_plan_from
                                  ? `Measured against the plan saved for ${line.prior_month_plan_from}.`
                                  : undefined
                              }
                            >
                              Last month:{' '}
                              <LastMonthSpend
                                spent={line.prior_month_spent_minor}
                                budgeted={line.prior_month_planned_minor}
                              />
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <MerchantCategoryList />
    </div>
  )
}
