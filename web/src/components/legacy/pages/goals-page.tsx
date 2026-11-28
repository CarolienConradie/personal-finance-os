'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CalendarDays, Pencil, Plus, Sparkles, Target } from 'lucide-react'
import { GoalDialog } from '../goal-dialog'
import { Button } from '@/components/legacy/ui/button'
import { Badge } from '@/components/legacy/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { Progress } from '@/components/legacy/ui/progress'
import GoalsLoading from '@/app/(app)/goals/loading'
import { api, type Goal } from '@/lib/legacy/api'
import { formatDate, formatMoney, formatPercent } from '@/lib/legacy/format'

export function GoalsPage() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['goals'],
    queryFn: api.goals,
  })

  const goals = data?.data ?? []
  const active = goals.filter((goal) => goal.status === 'active')
  const finished = goals.filter((goal) => goal.status !== 'active')
  const totalTarget = active.reduce((sum, goal) => sum + goal.target_minor, 0)
  const totalSaved = active.reduce((sum, goal) => sum + goal.current_minor, 0)
  const monthly = active.reduce((sum, goal) => sum + goal.monthly_contribution_minor, 0)

  if (isLoading) {
    return <GoalsLoading />
  }

  if (isError) {
    return (
      <Card>
        <EmptyState title="Could not load goals" description="Check that the API is running." />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Savings goals</p>
          <h1 className="font-display text-2xl text-ink">Give every rand a destination</h1>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setEditingGoal(null)
            setDialogOpen(true)
          }}
        >
          <Plus className="size-3.5" />
          Add goal
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Active goals</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{active.length}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Saved towards goals</p>
          <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">{formatMoney(totalSaved)}</p>
          <p className="mt-1 text-xs text-ink-muted">of {formatMoney(totalTarget)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Monthly commitment</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{formatMoney(monthly)}</p>
        </Card>
      </div>

      {goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target className="size-5" />}
            title="No goals yet"
            description="Add a goal so your savings have a destination."
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {active.map((goal) => (
              <Card key={goal.id} className="relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald via-sage to-ochre" />
                <CardHeader
                  title={goal.name}
                  subtitle={
                    goal.account ? `Linked to ${goal.account.name}` : goal.target_date ? `Target ${formatDate(goal.target_date)}` : 'No target date'
                  }
                  action={
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${goal.name}`}
                        onClick={() => {
                          setEditingGoal(goal)
                          setDialogOpen(true)
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Badge tone={goal.on_track ? 'emerald' : 'ochre'}>{goal.on_track ? 'On track' : 'Needs attention'}</Badge>
                    </div>
                  }
                />
                <CardContent>
                  <div className="flex items-baseline justify-between">
                    <p className="font-display text-3xl leading-none text-ink tnum">{formatMoney(goal.current_minor)}</p>
                    <p className="text-sm text-ink-muted tnum">of {formatMoney(goal.target_minor)}</p>
                  </div>
                  {goal.account_balance_minor !== null ? (
                    <p className="mt-1 text-xs text-ink-muted">From the {goal.account?.name ?? 'linked'} balance</p>
                  ) : null}
                  <div className="mt-4">
                    <Progress value={goal.progress_percent} tone={goal.on_track ? 'emerald' : 'ochre'} />
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-ink-muted">
                    <span>{formatPercent(goal.progress_percent, 1)} funded</span>
                    <span>{formatMoney(goal.remaining_minor)} to go</span>
                  </div>

                  <div className="mt-5 grid gap-3 rounded-2xl bg-sand/60 p-4 sm:grid-cols-2">
                    <div>
                      <p className="text-[0.62rem] uppercase tracking-[0.16em] text-ink-muted/70">Monthly saving</p>
                      <p className="mt-1 text-sm font-medium text-ink tnum">
                        {formatMoney(goal.monthly_contribution_minor)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[0.62rem] uppercase tracking-[0.16em] text-ink-muted/70">Required monthly</p>
                      <p className="mt-1 text-sm font-medium text-ink tnum">
                        {goal.required_monthly_minor ? formatMoney(goal.required_monthly_minor) : '—'}
                      </p>
                    </div>
                  </div>

                  {goal.projected_completion_date ? (
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted">
                      <CalendarDays className="size-3.5" />
                      Projected complete {formatDate(goal.projected_completion_date, 'MMMM yyyy')}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>

          {finished.length > 0 ? (
            <Card>
              <CardHeader title="Archived goals" subtitle={`${finished.length} completed or paused`} />
              <CardContent className="pt-1">
                <ul className="divide-y divide-line/60">
                  {finished.map((goal) => (
                    <li key={goal.id} className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0">
                      <span className="flex size-9 items-center justify-center rounded-xl bg-sage/20 text-emerald">
                        <Sparkles className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-ink">{goal.name}</p>
                        <p className="text-xs text-ink-muted tnum">
                          {formatMoney(goal.current_minor)} of {formatMoney(goal.target_minor)}
                        </p>
                      </div>
                      <Badge tone={goal.status === 'completed' ? 'emerald' : 'neutral'}>
                        {goal.status === 'completed' ? 'Completed' : 'Paused'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      <GoalDialog
        key={`${dialogOpen ? 'open' : 'closed'}-${editingGoal?.id ?? 'new'}`}
        goal={editingGoal}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  )
}
