'use client'

import { useQuery } from '@tanstack/react-query'
import { Download, FileText, Printer } from 'lucide-react'
import { BudgetPanel } from '@/components/legacy/dashboard/budget-panel'
import { CashFlowPanel } from '@/components/legacy/dashboard/cash-flow-panel'
import { NetWorthPanel } from '@/components/legacy/dashboard/net-worth-panel'
import { SpendingPanel } from '@/components/legacy/dashboard/spending-panel'
import { Button } from '@/components/legacy/ui/button'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import ReportsLoading from '@/app/(app)/reports/loading'
import { api } from '@/lib/legacy/api'
import { formatMoney, formatPercent } from '@/lib/legacy/format'

export function ReportsPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.dashboard(),
  })

  const dashboard = data?.data

  if (isLoading) {
    return <ReportsLoading />
  }

  if (isError || !dashboard) {
    return (
      <Card>
        <EmptyState title="Could not load reports" description="Check that the API is running." />
      </Card>
    )
  }

  const { kpis, charts, budget, period, as_of: asOf } = dashboard
  const totalSpend = charts.spending_by_category.reduce((sum, row) => sum + row.amount_minor, 0)
  const savings = kpis.income_received_minor - kpis.expenses_minor

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-6">
          <div className="flex items-start gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-forest/5 text-forest">
              <FileText className="size-5" strokeWidth={1.7} />
            </span>
            <div>
              <h2 className="font-display text-2xl text-ink">Monthly report</h2>
              <p className="mt-1 text-sm text-ink-muted">
                {period.label} · data as of {asOf}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Download className="size-4" /> Export PDF
            </Button>
          </div>
        </div>

        <div className="grid gap-6 border-t border-line/70 bg-sand/50 px-6 py-5 sm:grid-cols-2 xl:grid-cols-4">
          <ReportStat label="Income received" value={formatMoney(kpis.income_received_minor)} />
          <ReportStat label="Expenses" value={formatMoney(kpis.expenses_minor)} />
          <ReportStat
            label="Net movement"
            value={formatMoney(savings)}
            tone={savings >= 0 ? 'emerald' : 'terracotta'}
          />
          <ReportStat
            label="Savings rate"
            value={kpis.savings_rate === null ? '—' : formatPercent(kpis.savings_rate * 100, 1)}
            tone="emerald"
          />
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <CashFlowPanel data={charts.income_vs_expenses} />
        </div>
        <SpendingPanel data={charts.spending_by_category} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Spending breakdown" subtitle={`${formatMoney(totalSpend)} across categories`} />
          <CardContent className="pt-1">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/60">
                    <th className="pb-3 font-medium">Category</th>
                    <th className="pb-3 text-right font-medium">Spent</th>
                    <th className="pb-3 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {charts.spending_by_category.map((row) => (
                    <tr key={row.category_id}>
                      <td className="py-3">
                        <span className="flex items-center gap-2 text-ink">
                          <span className="size-2 rounded-full" style={{ backgroundColor: row.color }} />
                          {row.name}
                        </span>
                      </td>
                      <td className="py-3 text-right text-ink tnum">{formatMoney(row.amount_minor)}</td>
                      <td className="py-3 text-right text-ink-muted tnum">
                        {totalSpend > 0 ? formatPercent((row.amount_minor / totalSpend) * 100, 1) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <BudgetPanel budget={budget} />
      </div>

      <NetWorthPanel kpis={kpis} series={charts.net_worth} asOf={asOf} />
    </div>
  )
}

function ReportStat({ label, value, tone = 'ink' }: { label: string; value: string; tone?: 'ink' | 'emerald' | 'terracotta' }) {
  return (
    <div>
      <p className="text-[0.65rem] uppercase tracking-[0.18em] text-ink-muted/70">{label}</p>
      <p
        className={
          tone === 'emerald'
            ? 'mt-2 font-display text-2xl text-emerald tnum'
            : tone === 'terracotta'
              ? 'mt-2 font-display text-2xl text-terracotta tnum'
              : 'mt-2 font-display text-2xl text-ink tnum'
        }
      >
        {value}
      </p>
    </div>
  )
}
