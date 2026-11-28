'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, startOfMonth } from 'date-fns'
import { Pencil, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Dialog } from '@/components/legacy/ui/dialog'
import { Field, Input } from '@/components/legacy/ui/form'
import { Skeleton } from '@/components/legacy/ui/skeleton'
import { api, type BudgetSummary } from '@/lib/legacy/api'
import { budgetGroupForSlug, BUDGET_GROUPS } from '@/lib/legacy/budget-groups'
import { formatMoney, parseRandInput, randInputValue } from '@/lib/legacy/format'

interface BudgetEditorDialogProps {
  budget: BudgetSummary | null
}

function suggestedAmounts(categories: { category_id: number; suggested_minor: number }[]) {
  return Object.fromEntries(categories.map((category) => [category.category_id, randInputValue(category.suggested_minor)]))
}

export function BudgetEditorDialog({ budget }: BudgetEditorDialogProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [periodStart, setPeriodStart] = useState('')
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const queryClient = useQueryClient()

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.categories(),
    enabled: open,
  })

  const suggestionQuery = useQuery({
    queryKey: ['budget-suggestion'],
    queryFn: () => api.budgetSuggestion(),
  })

  const suggestion = suggestionQuery.data?.data
  const categories = (categoriesQuery.data?.data ?? []).filter(
    (category) => category.type === 'expense' && category.parent_id === null,
  )

  const groupedCategories = BUDGET_GROUPS.map((group) => ({
    ...group,
    categories: categories.filter((category) => budgetGroupForSlug(category.slug) === group.id),
  })).filter((group) => group.categories.length > 0)

  const plannedTotal = categories.reduce((total, category) => {
    return total + (parseRandInput(amounts[category.id] ?? '') ?? 0)
  }, 0)

  const save = useMutation({
    mutationFn: () =>
      api.saveBudget({
        period_start: periodStart,
        name: name.trim() || undefined,
        lines: categories
          .map((category) => ({
            category_id: category.id,
            planned_minor: parseRandInput(amounts[category.id] ?? '') ?? 0,
          }))
          .filter((line) => line.planned_minor > 0),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['budget'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['budget-suggestion'] }),
      ])
      toast.success(budget ? 'Budget updated' : 'Budget created')
      setOpen(false)
    },
    onError: () => toast.error('Could not save the budget. Check the amounts and try again.'),
  })

  function showEditor() {
    const nextAmounts: Record<number, string> = {}
    const today = new Date()

    for (const line of budget?.lines ?? []) {
      nextAmounts[line.category_id] = randInputValue(line.planned_minor)
    }

    if (!budget && suggestion) {
      Object.assign(nextAmounts, suggestedAmounts(suggestion.categories))
    }

    setName(budget?.name ?? `Monthly plan — ${format(today, 'MMMM yyyy')}`)
    setPeriodStart(budget?.period_start ?? format(startOfMonth(today), 'yyyy-MM-dd'))
    setAmounts(nextAmounts)
    setOpen(true)
  }

  function applySuggestions() {
    if (!suggestion) return

    setAmounts(suggestedAmounts(suggestion.categories))
    toast.info('Suggested amounts applied')
  }

  return (
    <>
      <Button variant={budget ? 'secondary' : 'primary'} onClick={showEditor}>
        {budget ? <Pencil className="size-4" /> : <Plus className="size-4" />}
        {budget ? 'Edit plan' : 'Create budget'}
      </Button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={budget ? 'Edit monthly budget' : 'Create a monthly budget'}
        description="Set aside savings first, then give each spending group a monthly envelope. New months start with the same plan and no rollover."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" form="budget-editor-form" disabled={save.isPending || categoriesQuery.isLoading}>
              {save.isPending ? 'Saving…' : 'Save budget'}
            </Button>
          </>
        }
      >
        <form
          id="budget-editor-form"
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Plan name">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Monthly plan" />
          </Field>

          {suggestionQuery.isLoading ? (
            <Skeleton className="h-28" />
          ) : suggestion ? (
            <div className="rounded-2xl border border-emerald/20 bg-emerald/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Sparkles className="size-4 text-emerald" />
                  Savings-first starting point
                </p>
                <Button type="button" variant="secondary" size="sm" onClick={applySuggestions}>
                  Use suggested amounts
                </Button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Payslip</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.income_minor)}</p>
                </div>
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Savings goal</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.savings_goal_minor)}</p>
                </div>
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Available</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(suggestion.available_minor)}</p>
                </div>
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/75">Your plan</p>
                  <p className="mt-1 font-medium text-ink tnum">{formatMoney(plannedTotal)}</p>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                Based on {suggestion.basis_label}, excluding this month, with a {suggestion.buffer_percent}% buffer. Savings
                defaults to 20% of your average payslip. Other deposits and interest are excluded.
              </p>
            </div>
          ) : null}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[0.7rem] font-medium uppercase tracking-[0.14em] text-ink-muted/75">Envelopes</p>
              <p className="text-sm font-medium text-ink tnum">{formatMoney(plannedTotal)} planned</p>
            </div>

            {categoriesQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : groupedCategories.length ? (
              <div className="space-y-5">
                {groupedCategories.map((group) => (
                  <div key={group.id}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <p className="text-xs font-medium text-ink-muted">{group.label}</p>
                      <p className="text-xs text-ink-muted tnum">
                        {formatMoney(
                          group.categories.reduce(
                            (total, category) => total + (parseRandInput(amounts[category.id] ?? '') ?? 0),
                            0,
                          ),
                        )}
                      </p>
                    </div>
                    <div className="divide-y divide-line rounded-2xl border border-line">
                      {group.categories.map((category) => (
                        <label
                          key={category.id}
                          className="flex items-center gap-3 px-4 py-3 transition hover:bg-surface-muted/60"
                        >
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                          <span className="min-w-0 flex-1 text-sm text-ink">{category.name}</span>
                          <Input
                            value={amounts[category.id] ?? ''}
                            onChange={(event) =>
                              setAmounts((current) => ({ ...current, [category.id]: event.target.value }))
                            }
                            placeholder="0.00"
                            inputMode="decimal"
                            className="h-9 w-32 text-right tnum"
                            aria-label={`${category.name} budget`}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-surface-muted px-4 py-3 text-sm text-ink-muted">
                No expense categories are available yet.
              </p>
            )}
          </div>
        </form>
      </Dialog>
    </>
  )
}
