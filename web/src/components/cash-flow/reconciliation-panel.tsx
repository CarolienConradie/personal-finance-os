'use client'

import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, CircleCheck, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Pagination } from '@/components/ui/pagination'
import { api, type ReconciliationItem } from '@/lib/finance/api'
import { formatDate, formatMoney } from '@/lib/finance/format'

const RECONCILIATION_PAGE_SIZE = 8

export function ReconciliationPanel() {
  const [page, setPage] = useState(1)
  const reconciliationQuery = useQuery({
    // Under `forecast`, so whatever refreshes the forecast refreshes this too.
    queryKey: ['forecast', 'accuracy'],
    queryFn: () => api.reconciliation(),
  })

  if (reconciliationQuery.isLoading) {
    return null
  }

  if (reconciliationQuery.isError) {
    return (
      <Card>
        <CardHeader title="Forecast accuracy" subtitle="Could not load forecast vs actual comparisons." />
      </Card>
    )
  }

  const data = reconciliationQuery.data?.data
  if (!data) {
    return null
  }

  const { summary } = data
  const tone = summary.variance_minor > 0 ? 'terracotta' : 'emerald'
  const notes = [
    summary.everyday_spend_count > 0
      ? `Everyday spending came to ${formatMoney(summary.everyday_spend_minor)} over ${summary.everyday_spend_count} purchase${summary.everyday_spend_count === 1 ? '' : 's'}. It was never a bill or a regular payment, so it is not compared.`
      : null,
    summary.pending_events > 0
      ? `${summary.pending_events} payment${summary.pending_events === 1 ? ' is' : 's are'} still waited for and not counted yet.`
      : null,
  ].filter((note) => note !== null)
  const totalPages = Math.max(1, Math.ceil(data.items.length / RECONCILIATION_PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visibleItems = data.items.slice(
    (currentPage - 1) * RECONCILIATION_PAGE_SIZE,
    currentPage * RECONCILIATION_PAGE_SIZE,
  )

  return (
    <Card>
      <CardHeader
        title="Forecast accuracy"
        subtitle={`${formatDate(data.from)} to ${formatDate(data.to)} · matched ${summary.matched_events} of ${summary.forecast_events} expected payment${summary.forecast_events === 1 ? '' : 's'}`}
        action={<Badge tone={summary.outliers > 0 ? 'ochre' : 'emerald'}>{`${summary.outliers} outlier${summary.outliers === 1 ? '' : 's'}`}</Badge>}
      />
      <CardContent className="space-y-4 pt-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Expected</p>
            <p className="text-sm font-medium">{formatMoney(summary.forecast_outflow_minor)}</p>
          </div>
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Paid</p>
            <p className="text-sm font-medium">{formatMoney(summary.actual_outflow_minor)}</p>
          </div>
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Variance</p>
            <p className={`text-sm font-medium ${tone === 'terracotta' ? 'text-terracotta' : 'text-emerald'}`}>
              {formatMoney(summary.variance_minor)}
            </p>
          </div>
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Variable-spend buffer</p>
            <p className="text-sm font-medium">{formatMoney(summary.variable_spend_buffer_minor)}</p>
          </div>
        </div>

        {notes.length > 0 ? (
          <div className="space-y-1 rounded-2xl border border-line bg-surface-muted px-4 py-3 text-left text-sm leading-relaxed text-ink-muted">
            {notes.map((note) => (
              <p key={note} className="flex items-start gap-2.5">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-slate/60" />
                {note}
              </p>
            ))}
          </div>
        ) : null}

        {summary.missed_events > 0 ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-ochre/20 bg-ochre/8 px-4 py-3 text-left text-sm leading-relaxed text-ochre">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <p>
              {`${summary.missed_events} expected payment${summary.missed_events === 1 ? '' : 's'} had no matching transaction.`}
            </p>
          </div>
        ) : null}

        <div className="space-y-2">
          {visibleItems.map((item) => (
            <div key={item.reference_id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium">{item.label}</p>
                  {item.kind === 'detected' ? (
                    <Badge tone="slate" className="shrink-0 px-1.5 py-0 text-[0.6rem]">
                      Inferred
                    </Badge>
                  ) : null}
                  {item.outlier ? <TriangleAlert className="size-3.5 shrink-0 text-terracotta" /> : null}
                </div>
                <p className="text-xs text-ink-muted">
                  {formatDate(item.date)}
                  {item.account_name ? ` · ${item.account_name}` : ''}
                  {item.actual_description ? ` · ${item.actual_description}` : ''}
                  {item.actual_minor === null && item.forecast_minor !== null
                    ? ` · ${formatMoney(item.forecast_minor)} expected`
                    : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={statusTone(item.status)}>
                  {item.status === 'matched' || item.status === 'settled' ? (
                    <CircleCheck className="mr-1 size-3" />
                  ) : null}
                  {statusLabel(item)}
                </Badge>
                <div className="text-right">
                  <p className="text-sm font-medium">
                    {item.actual_minor !== null ? formatMoney(item.actual_minor) : '—'}
                  </p>
                  {item.variance_minor !== null ? (
                    <p className={`flex items-center justify-end text-xs ${item.variance_minor > 0 ? 'text-terracotta' : 'text-emerald'}`}>
                      {item.variance_minor > 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
                      {formatMoney(Math.abs(item.variance_minor))}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
        <Pagination
          page={currentPage}
          totalPages={totalPages}
          total={data.items.length}
          label="events"
          onChange={setPage}
        />
      </CardContent>
    </Card>
  )
}

function statusTone(status: ReconciliationItem['status']): 'emerald' | 'ochre' | 'slate' {
  if (status === 'matched') return 'emerald'
  if (status === 'settled') return 'emerald'
  if (status === 'missed') return 'ochre'
  return 'slate'
}

function statusLabel({ status, forecast_minor: forecastMinor }: ReconciliationItem) {
  if (status === 'settled') return forecastMinor === null ? 'Paid' : 'Marked paid'
  return status.charAt(0).toUpperCase() + status.slice(1)
}
