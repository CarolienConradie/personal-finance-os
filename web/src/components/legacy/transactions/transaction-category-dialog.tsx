'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Dialog } from '@/components/legacy/ui/dialog'
import { Field, Select } from '@/components/legacy/ui/form'
import { api, canLeaveOutOfBudget, type Category, type Transaction } from '@/lib/legacy/api'

function categoryTypeFor(type: Transaction['type']): string {
  if (type === 'expense' || type === 'fee') return 'expense'
  if (type === 'income' || type === 'interest') return 'income'
  return 'transfer'
}

function flattenCategories(categories: Category[], parent?: string): Array<{ id: number; label: string }> {
  return categories.flatMap((category) => {
    const label = parent ? `${parent} › ${category.name}` : category.name
    return [{ id: category.id, label }, ...flattenCategories(category.children ?? [], label)]
  })
}

export function TransactionCategoryDialog({ transaction }: { transaction: Transaction }) {
  const [open, setOpen] = useState(false)
  const [categoryId, setCategoryId] = useState(transaction.category ? String(transaction.category.id) : '')
  const [applyFuture, setApplyFuture] = useState(false)
  const [applyExisting, setApplyExisting] = useState(false)
  const [excludeFromBudget, setExcludeFromBudget] = useState(transaction.exclude_from_budget)
  const queryClient = useQueryClient()

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: api.categories,
    enabled: open,
  })

  const canApplyFuture = transaction.type === 'expense' || transaction.type === 'fee'
  const canExclude = canLeaveOutOfBudget(transaction)
  const options = flattenCategories(
    (categoriesQuery.data?.data ?? []).filter((category) => category.type === categoryTypeFor(transaction.type)),
  )

  const categoryChanged = categoryId !== '' && Number(categoryId) !== (transaction.category?.id ?? 0)
  const budgetFlagChanged =
    canExclude && excludeFromBudget !== transaction.exclude_from_budget
  const hasChanges = categoryChanged || budgetFlagChanged || (canApplyFuture && applyFuture)

  const update = useMutation({
    mutationFn: async () => {
      if (budgetFlagChanged) {
        await api.updateTransaction(transaction.id, { exclude_from_budget: excludeFromBudget })
      }

      // The category endpoint requires a category, so only call it when there is one
      // to save — the budget toggle alone must work on an uncategorised transaction.
      if (categoryId === '') return

      await api.updateTransactionCategory(transaction.id, {
        category_id: Number(categoryId),
        apply_future: canApplyFuture && applyFuture,
        apply_existing: canApplyFuture && applyFuture && applyExisting,
      })
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['uncategorised-merchants'] }),
        queryClient.invalidateQueries({ queryKey: ['categories'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['budget'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['budget-usage'] }),
      ])
      toast.success(
        canApplyFuture && applyFuture
          ? 'Saved — future similar transactions will follow this category'
          : 'Transaction updated',
      )
      setOpen(false)
    },
    onError: () => toast.error('Could not update that category.'),
  })

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setCategoryId(transaction.category ? String(transaction.category.id) : '')
      setApplyFuture(false)
      setApplyExisting(false)
      setExcludeFromBudget(transaction.exclude_from_budget)
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={`Edit ${transaction.description}`}
      >
        <Pencil className="size-3.5" />
      </Button>

      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        title="Edit transaction"
        description={transaction.description}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={update.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="transaction-category-form"
              disabled={update.isPending || !hasChanges}
            >
              {update.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form
          id="transaction-category-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            update.mutate()
          }}
        >
          <Field label="Category">
            <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">Choose a category</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          {canExclude ? (
            <label className="flex items-start gap-3 rounded-2xl border border-line p-4 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-emerald"
                checked={excludeFromBudget}
                onChange={(event) => setExcludeFromBudget(event.target.checked)}
              />
              <span>
                <span className="block font-medium">Leave out of my budget</span>
                <span className="mt-0.5 block text-xs text-ink-muted">
                  For a top-up beyond what you planned — sweeping leftover cash into savings, say — so
                  only the planned amount eats into the envelope. It still shows in reports and balances.
                </span>
              </span>
            </label>
          ) : null}

          {canApplyFuture ? (
            <div className="space-y-3 rounded-2xl border border-line p-4">
              <label className="flex items-start gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-emerald"
                  checked={applyFuture}
                  onChange={(event) => {
                    setApplyFuture(event.target.checked)
                    if (!event.target.checked) setApplyExisting(false)
                  }}
                />
                <span>
                  <span className="block font-medium">Also categorise future similar transactions</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    Creates a rule for this merchant on this account.
                  </span>
                </span>
              </label>

              {applyFuture ? (
                <label className="flex items-start gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-emerald"
                    checked={applyExisting}
                    onChange={(event) => setApplyExisting(event.target.checked)}
                  />
                  <span>
                    <span className="block font-medium">Update past transactions too</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">
                      Applies the category to matching transactions on this account.
                    </span>
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}
        </form>
      </Dialog>
    </>
  )
}
