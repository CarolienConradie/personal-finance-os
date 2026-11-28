'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Tags, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/legacy/ui/badge'
import { Button } from '@/components/legacy/ui/button'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { Select } from '@/components/legacy/ui/form'
import { Skeleton } from '@/components/legacy/ui/skeleton'
import { api, type MerchantPaginationMeta } from '@/lib/legacy/api'
import { formatDate, formatMoney } from '@/lib/legacy/format'

const PER_PAGE = 10

function MerchantPagination({
  meta,
  onChange,
}: {
  meta?: MerchantPaginationMeta
  onChange: (page: number) => void
}) {
  if (!meta || meta.last_page <= 1) {
    return null
  }

  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-xs text-ink-muted">
      <p>
        Page {meta.current_page} of {meta.last_page} · {meta.total} merchants
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={meta.current_page <= 1}
          onClick={() => onChange(meta.current_page - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={meta.current_page >= meta.last_page}
          onClick={() => onChange(meta.current_page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

export function MerchantCategoryList() {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [showDismissed, setShowDismissed] = useState(false)
  const [activePage, setActivePage] = useState(1)
  const [dismissedPage, setDismissedPage] = useState(1)

  const activeQuery = useQuery({
    queryKey: ['uncategorised-merchants', 'active', activePage],
    queryFn: () => api.uncategorisedMerchants({ page: activePage, per_page: PER_PAGE, status: 'active' }),
  })
  const dismissedQuery = useQuery({
    queryKey: ['uncategorised-merchants', 'dismissed', dismissedPage],
    queryFn: () => api.uncategorisedMerchants({ page: dismissedPage, per_page: PER_PAGE, status: 'dismissed' }),
    enabled: showDismissed,
  })
  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.categories(),
  })

  const activeMerchants = activeQuery.data?.data ?? []
  const dismissedMerchants = dismissedQuery.data?.data ?? []
  const activeMeta = activeQuery.data?.meta
  const dismissedMeta = dismissedQuery.data?.meta
  const dismissedTotal = activeMeta?.dismissed_total ?? dismissedMeta?.total ?? 0
  const categories = categoriesQuery.data?.data ?? []

  const categoryOptions = categories.flatMap((category) => [
    { id: category.id, label: category.name },
    ...(category.children ?? [])
      .filter((child) => child.type === 'expense')
      .map((child) => ({ id: child.id, label: `${category.name} / ${child.name}` })),
  ])

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['uncategorised-merchants'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['budget'] }),
      queryClient.invalidateQueries({ queryKey: ['reports'] }),
      queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
    ])
  }

  const save = useMutation({
    mutationFn: (key: string) => {
      const categoryId = Number(selected[key])

      if (!categoryId) {
        throw new Error('Choose a category first')
      }

      return api.saveMerchantRule({ pattern: key, category_id: categoryId })
    },
    onSuccess: async (response) => {
      await refresh()
      toast.success(`Rule saved — ${response.data.updated_transactions} transactions categorised`)
      setSelected((current) => {
        const next = { ...current }
        delete next[response.data.pattern]
        return next
      })
    },
    onError: () => toast.error('Could not save that merchant rule.'),
  })

  const dismiss = useMutation({
    mutationFn: (key: string) => api.dismissMerchant(key),
    onSuccess: async () => {
      await refresh()
      toast.success('Merchant dismissed')
    },
    onError: () => toast.error('Could not dismiss that merchant.'),
  })

  const restore = useMutation({
    mutationFn: (key: string) => api.restoreMerchant(key),
    onSuccess: async () => {
      await refresh()
      toast.success('Merchant restored')
    },
    onError: () => toast.error('Could not restore that merchant.'),
  })

  return (
    <Card>
      <CardHeader
        title="Categorise recurring merchants"
        subtitle={`${activeMeta?.total ?? 0} merchants · Pick a category once; matching transactions and future imports follow the rule. Dismissals expire after 30 days.`}
        action={<Tags className="size-5 text-ink-muted" />}
      />
      <CardContent>
        {activeQuery.isLoading || categoriesQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : activeMerchants.length ? (
          <>
            <div className="divide-y divide-line rounded-2xl border border-line">
              {activeMerchants.map((merchant) => (
                <div key={merchant.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{merchant.sample}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span>{merchant.count} transactions</span>
                      <span className="tnum">{formatMoney(merchant.total_minor)}</span>
                      <Badge tone="neutral">last {formatDate(merchant.last_date)}</Badge>
                    </p>
                  </div>
                  <Select
                    value={selected[merchant.key] ?? ''}
                    onChange={(event) =>
                      setSelected((current) => ({ ...current, [merchant.key]: event.target.value }))
                    }
                    className="h-9 w-52 text-xs"
                    aria-label={`Category for ${merchant.sample}`}
                  >
                    <option value="">Choose category</option>
                    {categoryOptions.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.label}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!selected[merchant.key] || save.isPending || dismiss.isPending}
                    onClick={() => save.mutate(merchant.key)}
                  >
                    Apply
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={save.isPending || dismiss.isPending}
                    onClick={() => dismiss.mutate(merchant.key)}
                    aria-label={`Dismiss ${merchant.sample}`}
                  >
                    <X className="size-4" />
                    Dismiss
                  </Button>
                </div>
              ))}
            </div>
            <MerchantPagination meta={activeMeta} onChange={setActivePage} />
          </>
        ) : (
          <EmptyState
            icon={<Tags className="size-5" />}
            title="Nothing to categorise"
            description="New uncategorised merchants will appear here after your next import."
          />
        )}

        {dismissedTotal > 0 ? (
          <div className="mt-4 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setShowDismissed((current) => !current)}
              className="text-xs font-medium text-ink-muted transition hover:text-ink"
            >
              {showDismissed ? 'Hide' : 'Show'} dismissed ({dismissedTotal})
            </button>
            {showDismissed ? (
              dismissedQuery.isLoading ? (
                <div className="mt-3 space-y-2">
                  <Skeleton className="h-14" />
                  <Skeleton className="h-14" />
                </div>
              ) : dismissedMerchants.length ? (
                <>
                  <div className="mt-3 divide-y divide-line rounded-2xl border border-line">
                    {dismissedMerchants.map((merchant) => (
                      <div key={merchant.key} className="flex items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-ink-muted">{merchant.sample}</p>
                          <p className="text-xs text-ink-muted tnum">{formatMoney(merchant.total_minor)}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={restore.isPending}
                          onClick={() => restore.mutate(merchant.key)}
                        >
                          Restore
                        </Button>
                      </div>
                    ))}
                  </div>
                  <MerchantPagination meta={dismissedMeta} onChange={setDismissedPage} />
                </>
              ) : (
                <p className="mt-3 text-sm text-ink-muted">No dismissed merchants.</p>
              )
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
