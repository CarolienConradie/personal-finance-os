import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import type { BudgetSummary } from '@/lib/legacy/api'
import { formatMoney, formatPercent } from '@/lib/legacy/format'
import { cn } from '@/lib/legacy/utils'
import { Progress } from '@/components/legacy/ui/progress'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'

interface BudgetPanelProps {
  budget: BudgetSummary | null
}

export function BudgetPanel({ budget }: BudgetPanelProps) {
  return (
    <Card>
      <CardHeader
        title="Monthly budget"
        subtitle={budget?.name ?? 'No plan for this month yet'}
        action={
          <Link
            href="/budget"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            Open budget <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      {budget ? (
        <CardContent>
          <div className="grid grid-cols-3 gap-3 rounded-2xl bg-surface-muted p-4">
            <Stat label="Planned" value={formatMoney(budget.planned_minor)} />
            <Stat label="Spent" value={formatMoney(budget.actual_minor)} />
            <Stat
              label="Left"
              value={formatMoney(budget.remaining_minor)}
              tone={budget.remaining_minor < 0 ? 'danger' : 'good'}
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-emerald/5 px-3 py-2 text-xs text-ink-muted">
            <span>After commitments</span>
            <span className="flex items-center gap-2 tnum">
              <span className="text-[0.68rem] text-ink-muted/60">
                {formatMoney(budget.committed_minor)} reserved
              </span>
              <span
                className={cn(
                  'font-medium',
                  budget.remaining_after_committed_minor < 0 ? 'text-terracotta' : 'text-emerald',
                )}
              >
                {formatMoney(budget.remaining_after_committed_minor)}
              </span>
            </span>
          </div>

          <div className="mt-5 space-y-4">
            {budget.lines.map((line) => {
              const percent = Math.min(999, line.percent)
              const tone = line.percent > 100 ? 'terracotta' : line.percent > 80 ? 'ochre' : 'emerald'

              return (
                <div key={line.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: line.color }} />
                      <span className="truncate text-sm text-ink">{line.category}</span>
                    </div>
                    <span className="shrink-0 text-xs text-ink-muted tnum">
                      {formatMoney(line.actual_minor)} / {formatMoney(line.planned_minor)}
                    </span>
                  </div>
                  <Progress value={percent} tone={tone} />
                  <div className="mt-1 flex justify-between text-[0.68rem] text-ink-muted/70">
                    <span>{formatPercent(line.percent, 1)} used</span>
                    <span className={cn(line.remaining_minor < 0 && 'text-terracotta')}>
                      {line.remaining_minor < 0 ? 'Over by ' : ''}
                      {formatMoney(Math.abs(line.remaining_minor))} {line.remaining_minor < 0 ? '' : 'left'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          {budget.unbudgeted_minor > 0 ? (
            <p className="mt-4 rounded-xl bg-ochre/8 px-3 py-2 text-xs text-ochre">
              {formatMoney(budget.unbudgeted_minor)} of spending is outside the plan.
            </p>
          ) : null}
        </CardContent>
      ) : (
        <CardContent>
          <EmptyState title="No budget yet" description="Create a monthly plan to give every rand a job." />
        </CardContent>
      )}
    </Card>
  )
}

function Stat({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'neutral' | 'good' | 'danger' }) {
  return (
    <div>
      <p className="text-[0.62rem] uppercase tracking-[0.16em] text-ink-muted/60">{label}</p>
      <p
        className={cn(
          'mt-1 font-display text-xl tnum',
          tone === 'danger' ? 'text-terracotta' : tone === 'good' ? 'text-emerald' : 'text-ink',
        )}
      >
        {value}
      </p>
    </div>
  )
}
