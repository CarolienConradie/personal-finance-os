'use client'

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Landmark, PiggyBank, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useDeferredValue, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { RowsSkeleton } from '@/components/ui/skeleton'
import { AccountFilter } from '@/components/transactions/account-filter'
import { AddTransactionDialog } from '@/components/transactions/add-transaction-dialog'
import { TransactionCategoryDialog } from '@/components/transactions/transaction-category-dialog'
import { api, canLeaveOutOfBudget, type Transaction } from '@/lib/finance/api'
import { formatDate, formatMoney, titleCase } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'
import { toast } from 'sonner'

const typeOptions = [
  { value: '', label: 'All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'fee', label: 'Fees' },
  { value: 'interest', label: 'Interest' },
]

export function TransactionsPage() {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [accountIds, setAccountIds] = useState<number[]>([])
  const [page, setPage] = useState(1)
  const deferredSearch = useDeferredValue(search)

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ['transactions', { page, search: deferredSearch, type, accountIds }],
    queryFn: () =>
      api.transactions({
        page,
        per_page: 25,
        search: deferredSearch || undefined,
        type: type || undefined,
        account_ids: accountIds,
      }),
    placeholderData: keepPreviousData,
  })

  const summary = data?.summary
  const meta = data?.meta
  const rows = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => router.push('/imports')}>
          <Landmark className="size-4" />
          Import statement
        </Button>
        <AddTransactionDialog />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryTile label="Income in view" value={summary?.income_minor ?? 0} tone="emerald" />
        <SummaryTile label="Expenses in view" value={summary?.expenses_minor ?? 0} tone="ochre" />
        <SummaryTile label="Net movement" value={summary?.net_minor ?? 0} tone="ink" />
      </div>

      <Card>
        <CardHeader
          title="Transactions"
          subtitle="Search by merchant, reference or description"
          action={
            isFetching && !isLoading ? (
              <span className="text-[0.68rem] uppercase tracking-[0.16em] text-ink-muted/60">Updating…</span>
            ) : null
          }
        />

        <CardContent>
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted/60" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Search transactions"
                className="h-11 w-full rounded-full border border-line bg-surface pl-10 pr-4 text-sm text-ink outline-none transition placeholder:text-ink-muted/50 focus:border-emerald/50"
              />
            </label>

            {/* The native arrow sits hard against the pill's curve, so draw our own
                and give it room with pr-10. */}
            <label className="relative shrink-0">
              <select
                value={type}
                onChange={(event) => {
                  setType(event.target.value)
                  setPage(1)
                }}
                className="h-11 w-full appearance-none rounded-full border border-line bg-surface pl-4 pr-10 text-sm text-ink outline-none transition focus:border-emerald/50"
              >
                {typeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted/60" />
            </label>

            <AccountFilter
              value={accountIds}
              onChange={(ids) => {
                setAccountIds(ids)
                setPage(1)
              }}
            />
          </div>

          {isError ? (
            <EmptyState title="Could not load transactions" description="Check that the API is running, then refresh." />
          ) : isLoading ? (
            <div className="mt-5">
              <RowsSkeleton count={8} />
            </div>
          ) : rows.length === 0 ? (
            <EmptyState title="No matches" description="Try a different search, transaction type or account." />
          ) : (
            <>
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line/70 text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/60">
                      <th className="pb-3 pr-4 font-medium">Date</th>
                      <th className="pb-3 pr-4 font-medium">Transaction</th>
                      <th className="pb-3 pr-4 font-medium">Category</th>
                      <th className="pb-3 pr-4 font-medium">Account</th>
                      <th className="pb-3 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {rows.map((transaction) => (
                      <tr key={transaction.id} className="text-sm">
                        <td className="whitespace-nowrap py-3.5 pr-4 text-xs text-ink-muted tnum">
                          {formatDate(transaction.occurred_on, 'd MMM')}
                        </td>
                        <td className="py-3.5 pr-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                'flex size-7 shrink-0 items-center justify-center rounded-lg',
                                transaction.amount_minor >= 0 ? 'bg-emerald/10 text-emerald' : 'bg-forest/5 text-ink-muted',
                              )}
                            >
                              {transaction.amount_minor >= 0 ? (
                                <ArrowDownLeft className="size-3.5" />
                              ) : (
                                <ArrowUpRight className="size-3.5" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate font-medium text-ink">{transaction.description}</p>
                                {transaction.exclude_from_budget ? (
                                  <Badge tone="slate" title="Left out of budget envelopes">
                                    <PiggyBank className="size-3" /> Off budget
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="truncate text-[0.68rem] text-ink-muted">
                                {transaction.reference ?? titleCase(transaction.type)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 pr-4">
                          <div className="flex items-center justify-between gap-2">
                            {transaction.category ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                                <span
                                  className="size-1.5 rounded-full"
                                  style={{ backgroundColor: transaction.category.color }}
                                />
                                {transaction.category.name}
                              </span>
                            ) : (
                              <span className="text-xs text-ink-muted/50">Uncategorised</span>
                            )}
                            <div className="flex shrink-0 items-center gap-0.5">
                              {canLeaveOutOfBudget(transaction) ? (
                                <BudgetExclusionToggle transaction={transaction} />
                              ) : null}
                              <TransactionCategoryDialog transaction={transaction} />
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 text-xs text-ink-muted">{transaction.account?.name ?? '—'}</td>
                        <td
                          className={cn(
                            'whitespace-nowrap py-3.5 text-right font-medium tnum',
                            transaction.amount_minor >= 0 ? 'text-emerald' : 'text-ink',
                          )}
                        >
                          {transaction.amount_minor > 0 ? '+' : ''}
                          {formatMoney(transaction.amount_minor, { decimals: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {meta ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
                  <p className="text-xs text-ink-muted">
                    Showing {meta.from ?? 0}–{meta.to ?? 0} of {meta.total}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={meta.current_page <= 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                    >
                      <ChevronLeft className="size-4" /> Previous
                    </Button>
                    <Badge tone="neutral">
                      Page {meta.current_page} of {meta.last_page}
                    </Badge>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={meta.current_page >= meta.last_page}
                      onClick={() => setPage((current) => current + 1)}
                    >
                      Next <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BudgetExclusionToggle({ transaction }: { transaction: Transaction }) {
  const queryClient = useQueryClient()
  const next = !transaction.exclude_from_budget

  const toggle = useMutation({
    mutationFn: () => api.updateTransaction(transaction.id, { exclude_from_budget: next }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['budget'] }),
        queryClient.invalidateQueries({ queryKey: ['budget-usage'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
      toast.success(next ? 'Left out of your budget' : 'Counting toward your budget again')
    },
    onError: () => toast.error('Could not update that transaction.'),
  })

  return (
    <button
      type="button"
      onClick={() => toggle.mutate()}
      disabled={toggle.isPending}
      title={next ? 'Leave out of my budget' : 'Count toward my budget'}
      aria-label={
        next
          ? `Leave ${transaction.description} out of my budget`
          : `Count ${transaction.description} toward my budget`
      }
      aria-pressed={transaction.exclude_from_budget}
      className={cn(
        'flex size-7 items-center justify-center rounded-full transition disabled:opacity-40',
        transaction.exclude_from_budget
          ? 'bg-slate/10 text-slate hover:bg-slate/20'
          : 'text-ink-muted/40 hover:bg-forest/5 hover:text-ink-muted',
      )}
    >
      <PiggyBank className="size-3.5" />
    </button>
  )
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone: 'emerald' | 'ochre' | 'ink' }) {
  return (
    <Card className="p-5">
      <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">{label}</p>
      <p
        className={cn(
          'mt-3 font-display text-3xl leading-none tnum',
          tone === 'emerald' ? 'text-emerald' : tone === 'ochre' ? 'text-ochre' : 'text-ink',
        )}
      >
        {formatMoney(value)}
      </p>
    </Card>
  )
}
