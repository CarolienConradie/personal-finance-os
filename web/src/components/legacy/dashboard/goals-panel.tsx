import { ArrowUpRight, Target } from 'lucide-react'
import Link from 'next/link'
import type { Goal } from '@/lib/legacy/api'
import { formatMoney, formatPercent } from '@/lib/legacy/format'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { Progress } from '@/components/legacy/ui/progress'

interface GoalsPanelProps {
  goals: Goal[]
}

export function GoalsPanel({ goals }: GoalsPanelProps) {
  const items = [...goals].sort((a, b) => b.progress_percent - a.progress_percent)

  return (
    <Card className="flex h-[24rem] flex-col">
      <CardHeader
        title="Goals"
        subtitle="Progress on what matters"
        action={
          <Link
            href="/goals"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            All goals <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <CardContent className="flex min-h-0 flex-1 flex-col pt-4">
        {items.length > 0 ? (
          <div className="subtle-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
            {items.map((goal) => (
              <div key={goal.id}>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <span className="truncate text-sm text-ink">{goal.name}</span>
                  <span className="shrink-0 text-xs text-ink-muted tnum">
                    {formatMoney(goal.current_minor)} / {formatMoney(goal.target_minor)}
                  </span>
                </div>
                <Progress value={goal.progress_percent} tone={goal.on_track ? 'sage' : 'ochre'} />
                <div className="mt-1 flex justify-between text-[0.68rem] text-ink-muted/70">
                  <span>{formatPercent(goal.progress_percent, 1)} funded</span>
                  <span className={goal.on_track ? 'text-emerald' : 'text-ochre'}>
                    {goal.on_track ? 'On track' : 'Needs attention'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Target className="size-5" />} title="No goals yet" description="Name the future you are saving for." />
        )}
      </CardContent>
    </Card>
  )
}
