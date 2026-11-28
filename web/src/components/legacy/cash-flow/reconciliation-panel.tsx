'use client'

import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, CircleCheck, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/legacy/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { Pagination } from '@/components/legacy/ui/pagination'
import { dateKey } from '@/lib/dates'
import { api, type ReconciliationItem } from '@/lib/legacy/api'
import { formatDate, formatMoney } from '@/lib/legacy/format'

const RECONCILIATION_PAGE_SIZE = 8

interface ReconciliationPanelProps {
  from: string
  to: string
}

export function ReconciliationPanel({ from, to }: ReconciliationPanelProps) {
  const [page, setPage] = useState(1)
  const reconciliationQuery = useQuery({
    queryKey: ['reconciliation', from, to],
    queryFn: () => api.reconciliation(from, to),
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
  const today = dateKey(new Date())
  const pendingToday = data.items.filter((item) => item.status === 'pending' && item.date === today).length
  const pendingOther = summary.pending_events - pendingToday
  const missedDates = [...new Set(data.items.filter((item) => item.status === 'missed').map((item) => item.date))].sort()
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
        subtitle={`Compared ${data.from} to ${data.to} · matched ${summary.matched_events} of ${summary.forecast_events} forecast outflows`}
        action={<Badge tone={summary.outliers > 0 ? 'ochre' : 'emerald'}>{summary.outliers} outliers</Badge>}
      />
      <CardContent className="space-y-4 pt-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Forecast outflows</p>
            <p className="text-sm font-medium">{formatMoney(summary.forecast_outflow_minor)}</p>
          </div>
          <div className="rounded-xl border border-line px-3 py-2">
            <p className="text-xs text-ink-muted">Actual outflows</p>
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

        {summary.pending_events > 0 ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-muted px-4 py-3 text-left text-sm leading-relaxed text-ink-muted">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-slate/60" />
            <p>
              {pendingToday > 0
                ? `${pendingToday} scheduled payment${pendingToday === 1 ? '' : 's'} due today.`
                : null}
              {pendingToday > 0 && pendingOther > 0 ? ' ' : null}
              {pendingOther > 0
                ? `${pendingOther} forecast payment${pendingOther === 1 ? '' : 's'} ${pendingOther === 1 ? 'is' : 'are'} still pending or inferred.`
                : null}
            </p>
          </div>
        ) : null}

        {summary.missed_events > 0 || summary.unexpected_events > 0 ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-ochre/20 bg-ochre/8 px-4 py-3 text-left text-sm leading-relaxed text-ochre">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <p>
              {[
                summary.missed_events > 0
                  ? `${summary.missed_events} scheduled payment${summary.missed_events === 1 ? '' : 's'} from ${missedDates.map((date) => formatDate(date)).join(', ')} had no matching transaction`
                  : null,
                summary.unexpected_events > 0
                  ? `${summary.unexpected_events} actual outflow${summary.unexpected_events === 1 ? '' : 's'} did not line up with an obligation or forecast — link ${summary.unexpected_events === 1 ? 'it to one' : 'them to one'} or add ${summary.unexpected_events === 1 ? 'it' : 'them'} as an obligation`
                  : null,
              ].filter(Boolean).join('; ')}.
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
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={statusTone(item.status)}>
                  {item.status === 'matched' || item.status === 'settled' ? (
                    <CircleCheck className="mr-1 size-3" />
                  ) : null}
                  {statusLabel(item.status)}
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

function statusTone(status: ReconciliationItem['status']): 'emerald' | 'ochre' | 'terracotta' | 'slate' {
  if (status === 'matched') return 'emerald'
  if (status === 'settled') return 'emerald'
  if (status === 'missed') return 'ochre'
  if (status === 'unexpected') return 'terracotta'
  return 'slate'
}

function statusLabel(status: ReconciliationItem['status']) {
  if (status === 'settled') return 'Marked paid'
  if (status === 'unexpected') return 'Not forecast'
  return status.charAt(0).toUpperCase() + status.slice(1)
}
