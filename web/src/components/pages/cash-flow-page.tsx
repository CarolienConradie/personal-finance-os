'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Check, ChevronDown, ChevronUp, RotateCcw, Sparkles, Trash2, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { ObligationPanel, useObligationInvalidation } from '@/components/cash-flow/obligation-manager'
import { ReconciliationPanel } from '@/components/cash-flow/reconciliation-panel'
import { RecurringTransferDialog } from '@/components/cash-flow/recurring-transfer-dialog'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Pagination } from '@/components/ui/pagination'
import CashFlowLoading from '@/app/(app)/cash-flow/loading'
import { api, type ForecastEvent } from '@/lib/finance/api'
import { axisTickStyle, chartTooltipLabelStyle, chartTooltipStyle } from '@/lib/finance/chart'
import { formatDate, formatMoney, formatMoneyCompact, titleCase } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'
import { toast } from 'sonner'

const ranges = [30, 60, 90]
const EVENTS_PAGE_SIZE = 6
const subscribe = () => () => {}
let clientNow: number | undefined
const getNow = () => (clientNow ??= Date.now())
const getServerNow = () => 0

export function CashFlowPage() {
  const [days, setDays] = useState(30)
  const [eventsPage, setEventsPage] = useState(1)
  const [showDismissed, setShowDismissed] = useState(false)
  const now = useSyncExternalStore(subscribe, getNow, getServerNow)
  const range = useMemo(
    () => (now === 0 ? null : {
      from: format(now, 'yyyy-MM-dd'),
      to: format(addDays(now, days), 'yyyy-MM-dd'),
    }),
    [now, days],
  )
  const queryClient = useQueryClient()
  const invalidateObligations = useObligationInvalidation()

  const { data, isPending, isError } = useQuery({
    queryKey: ['forecast', { days }],
    queryFn: () => api.forecast(range?.from ?? '', range?.to ?? ''),
    enabled: range !== null,
  })
  const { data: dismissedData } = useQuery({
    queryKey: ['dismissed-cashflow-events'],
    queryFn: () => api.dismissedCashFlowEvents(),
  })

  const removeEvent = useMutation({
    mutationFn: (pattern: string) => api.dismissCashFlowEvent(pattern),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
        queryClient.invalidateQueries({ queryKey: ['dismissed-cashflow-events'] }),
        queryClient.invalidateQueries({ queryKey: ['reminders'] }),
      ])
    },
    onError: () => toast.error('Could not remove that event.'),
  })
  const restoreEvent = useMutation({
    mutationFn: (pattern: string) => api.restoreCashFlowEvent(pattern),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
        queryClient.invalidateQueries({ queryKey: ['dismissed-cashflow-events'] }),
        queryClient.invalidateQueries({ queryKey: ['reminders'] }),
      ])
    },
    onError: () => toast.error('Could not restore that event.'),
  })
  const setPaid = useMutation({
    // A one-off transfer has the same kind as a repeating one, so the status tells them apart.
    mutationFn: async ({ event, paid }: { event: ForecastEvent; paid: boolean }) => {
      const id = Number(event.reference_id)
      if (event.status === 'unpaid') await api.updateCommitment(id, { status: paid ? 'paid' : 'unpaid' })
      else await api.updateRecurringOccurrence(id, { status: paid ? 'paid' : 'scheduled' })
    },
    onSuccess: async (_result, { event, paid }) => {
      await invalidateObligations()
      if (!paid) toast.success('Moved back to unpaid')
      // Once paid, an overdue bill is on no list, so this is the only way back.
      else toast.success('Marked paid', { action: { label: 'Undo', onClick: () => setPaid.mutate({ event, paid: false }) } })
    },
    onError: () => toast.error('Could not update that bill.'),
  })

  const forecast = data?.data
  const dismissedEvents = dismissedData?.data ?? []
  const eventsTotalPages = forecast ? Math.max(1, Math.ceil(forecast.events.length / EVENTS_PAGE_SIZE)) : 1
  const currentEventsPage = Math.min(eventsPage, eventsTotalPages)
  const visibleEvents = forecast
    ? forecast.events.slice(
        (currentEventsPage - 1) * EVENTS_PAGE_SIZE,
        currentEventsPage * EVENTS_PAGE_SIZE,
      )
    : []

  if (isPending) {
    return <CashFlowLoading />
  }

  if (isError || !forecast) {
    return (
      <Card>
        <EmptyState title="Could not load the forecast" description="Check that the API is running." />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1">
          {ranges.map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setDays(range)}
              className={cn(
                'rounded-full px-3.5 py-1.5 text-xs font-medium transition',
                days === range ? 'bg-forest text-white' : 'text-ink-muted hover:text-ink',
              )}
            >
              {range} days
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <p className="text-xs text-ink-muted">
            {formatDate(forecast.from)} → {formatDate(forecast.to)}
          </p>
          <RecurringTransferDialog />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <ForecastStat
          label="Starting balance"
          value={formatMoney(forecast.starting_main_minor)}
          icon={CalendarClock}
          tone="slate"
        />
        <ForecastStat
          label="Projected balance"
          value={formatMoney(forecast.ending_main_minor ?? 0)}
          icon={TrendingUp}
          tone="emerald"
        />
        <ForecastStat
          label="Lowest point"
          value={formatMoney(forecast.minimum_main_minor ?? 0)}
          icon={TrendingDown}
          tone={forecast.minimum_main_minor !== null && forecast.minimum_main_minor < 0 ? 'terracotta' : 'ochre'}
          hint={forecast.minimum_date ? formatDate(forecast.minimum_date) : undefined}
        />
        <ForecastStat
          label="Committed outflows"
          value={formatMoney(forecast.committed_outflows_minor)}
          icon={TriangleAlert}
          tone="ochre"
        />
        <ForecastStat
          label="Inferred outflows"
          value={formatMoney(forecast.inferred_outflows_minor)}
          icon={Sparkles}
          tone="slate"
        />
      </div>

      {forecast.alerts.length > 0 ? (
        <div className="space-y-2">
          {forecast.alerts.map((alert, index) => (
            <div
              key={`${alert.type}-${index}`}
              className="flex items-start gap-2.5 rounded-2xl border border-ochre/20 bg-ochre/8 px-4 py-3 text-sm text-ochre"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {alert.message}
            </div>
          ))}
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Main account path"
          subtitle="Daily projected balance after committed payments, scheduled bills and expected income through the next payday"
          action={<Badge tone={forecast.shortfall ? 'terracotta' : 'emerald'}>{forecast.shortfall ? 'Shortfall risk' : 'No shortfall'}</Badge>}
        />

        <CardContent>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 900, height: 300 }}>
              <AreaChart data={forecast.daily} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1f6f4a" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#1f6f4a" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e3ddd0" strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={axisTickStyle}
                  dy={8}
                  interval={Math.max(0, Math.floor(forecast.daily.length / 8))}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={axisTickStyle}
                  width={54}
                  tickFormatter={(value) => formatMoneyCompact(Number(value))}
                />
                <ReferenceLine y={0} stroke="#a65a4a" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  labelStyle={chartTooltipLabelStyle}
                  formatter={(value) => [formatMoney(Number(value)), 'Main balance']}
                />
                <Area
                  type="monotone"
                  dataKey="main_balance_minor"
                  isAnimationActive={false}
                  stroke="#1f6f4a"
                  strokeWidth={2.5}
                  fill="url(#forecastFill)"
                  activeDot={{ r: 4, strokeWidth: 2, stroke: '#fffdf8' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <ObligationPanel />

      <Card>
        <CardHeader
          title="Scheduled events"
          subtitle={`${forecast.events.length} movements in this window · inferred and estimated items are forecasts`}
        />
        <CardContent className="pt-3">
          {forecast.events.length === 0 ? (
            <EmptyState title="Nothing scheduled" description="No bills or income expected in this window." />
          ) : (
            <>
              <div className="overflow-x-auto rounded-xl border border-line/60">
                <table className="w-full min-w-[680px] border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="border-b border-line/70 text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/60">
                    <th className="bg-surface pb-3 pt-3 pl-4 pr-4 font-medium">Date</th>
                    <th className="bg-surface pb-3 pt-3 pr-4 font-medium">Event</th>
                    <th className="bg-surface pb-3 pt-3 pr-4 font-medium">Type</th>
                    <th className="bg-surface pb-3 pt-3 pr-4 font-medium">Account</th>
                    <th className="bg-surface pb-3 pt-3 pr-4 text-right font-medium">Amount</th>
                    <th className="bg-surface pb-3 pt-3 pl-4 pr-4 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {visibleEvents.map((event) => (
                    <tr key={`${event.kind}-${event.reference_id}`} className="text-sm">
                      <td className="whitespace-nowrap py-3.5 pl-4 pr-4 text-xs text-ink-muted tnum">
                        {formatDate(event.date, 'd MMM')}
                      </td>
                      <td className="py-3.5 pr-4">
                        <p className="font-medium text-ink">{event.title}</p>
                        <p className="text-[0.68rem] text-ink-muted">
                          {event.category ?? 'Uncategorised'}
                          {event.cadence_label ? ` · Learns ${event.cadence_label.toLowerCase()}` : ''}
                          {event.payment_strategy === 'median' ? ' · Based on recent median' : ''}
                        </p>
                        {event.due_on ? (
                          <p className="text-[0.68rem] font-medium text-terracotta">
                            Overdue since {formatDate(event.due_on, 'd MMM')}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3.5 pr-4">
                        <Badge tone={event.kind === 'income' ? 'emerald' : event.kind === 'transfer' ? 'slate' : 'ochre'}>
                          {titleCase(event.kind)}
                        </Badge>
                        {event.kind === 'detected' ? <Badge tone="slate">Inferred</Badge> : null}
                        {event.status === 'estimated' ? <Badge tone="slate">Estimate</Badge> : null}
                        {event.payment_strategy === 'full_balance' ? <Badge tone="emerald">Payoff plan</Badge> : null}
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-ink-muted">{event.account_name}</td>
                      <td
                        className={cn(
                          'whitespace-nowrap py-3.5 text-right font-medium tnum',
                          event.amount_minor > 0 ? 'text-emerald' : 'text-ink',
                        )}
                      >
                        {event.amount_minor > 0 ? <ArrowDownLeft className="mr-1 inline size-3.5" /> : <ArrowUpRight className="mr-1 inline size-3.5" />}
                        {formatMoney(event.amount_minor)}
                      </td>
                      <td className="py-3.5 pl-4 pr-4 text-right">
                        {event.kind === 'detected' ? (
                          <button
                            type="button"
                            disabled={removeEvent.isPending}
                            onClick={() => {
                              if (event.pattern_key) removeEvent.mutate(event.pattern_key)
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[0.68rem] font-medium text-ink-muted transition hover:border-terracotta/40 hover:text-terracotta disabled:opacity-50"
                          >
                            <Trash2 className="size-3" />
                            Remove
                          </button>
                        ) : event.due_on && event.kind !== 'credit_card' ? (
                          <button
                            type="button"
                            disabled={setPaid.isPending}
                            aria-label={`Mark ${event.title} paid`}
                            onClick={() => setPaid.mutate({ event, paid: true })}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line px-2.5 py-1 text-[0.68rem] font-medium text-ink-muted transition hover:border-emerald/40 hover:text-emerald disabled:opacity-50"
                          >
                            <Check className="size-3" />
                            Mark paid
                          </button>
                        ) : (
                          <span className="text-[0.68rem] text-ink-muted/60">Source</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {Array.from({ length: EVENTS_PAGE_SIZE - visibleEvents.length }, (_, index) => (
                    <tr key={`placeholder-${index}`} aria-hidden className="invisible">
                      <td className="px-4 py-3 text-sm">Placeholder</td>
                      <td className="pr-4 text-sm">Placeholder</td>
                      <td className="pr-4 text-sm">Placeholder</td>
                      <td className="pr-4 text-sm">Placeholder</td>
                      <td className="pr-4 text-right text-sm">R0.00</td>
                      <td className="pl-4 pr-4 text-right text-sm">Action</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={currentEventsPage}
              totalPages={eventsTotalPages}
              total={forecast.events.length}
              label="events"
              onChange={setEventsPage}
            />
            </>
          )}

          {dismissedEvents.length > 0 ? (
            <div className="mt-5 rounded-2xl border border-line/70 bg-surface/60 p-4">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 text-left"
                onClick={() => setShowDismissed((value) => !value)}
                aria-expanded={showDismissed}
              >
                <span className="text-[0.68rem] uppercase tracking-[0.14em] text-ink-muted/70">
                  Removed inferred events · {dismissedEvents.length}
                </span>
                {showDismissed ? <ChevronUp className="size-4 text-ink-muted" /> : <ChevronDown className="size-4 text-ink-muted" />}
              </button>
              {showDismissed ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {dismissedEvents.map((pattern) => (
                    <button
                      key={pattern}
                      type="button"
                      disabled={restoreEvent.isPending}
                      onClick={() => restoreEvent.mutate(pattern)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink-muted transition hover:border-emerald/40 hover:text-emerald disabled:opacity-50"
                    >
                      <RotateCcw className="size-3" />
                      {pattern}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ReconciliationPanel from={forecast.from} to={forecast.to} />
    </div>
  )
}

function ForecastStat({
  label,
  value,
  icon: Icon,
  tone,
  hint,
}: {
  label: string
  value: string
  icon: typeof TrendingUp
  tone: 'emerald' | 'ochre' | 'terracotta' | 'slate'
  hint?: string
}) {
  const tones = {
    emerald: 'bg-emerald/10 text-emerald',
    ochre: 'bg-ochre/10 text-ochre',
    terracotta: 'bg-terracotta/10 text-terracotta',
    slate: 'bg-slate/10 text-slate',
  }

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">{label}</p>
        <span className={cn('flex size-8 items-center justify-center rounded-xl', tones[tone])}>
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-4 font-display text-2xl leading-none text-ink tnum">{value}</p>
      {hint ? <p className="mt-2 text-xs text-ink-muted">{hint}</p> : null}
    </Card>
  )
}
