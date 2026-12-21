'use client'

import { useQuery } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BellRing, CalendarClock, CalendarDays, CreditCard, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Pagination } from '@/components/ui/pagination'
import CalendarLoading from '@/app/(app)/calendar/loading'
import { api, type ForecastEvent } from '@/lib/finance/api'
import { formatDate, formatMoney, relativeDay, titleCase } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'

const DAYS = 30
const DAYS_PAGE_SIZE = 5
const subscribe = () => () => {}
let clientNow: number | undefined
const getNow = () => (clientNow ??= Date.now())
const getServerNow = () => 0

const eventStyles: Record<string, { icon: typeof CalendarClock; className: string }> = {
  income: { icon: ArrowDownLeft, className: 'bg-emerald/10 text-emerald' },
  transfer: { icon: ArrowLeftRight, className: 'bg-slate/10 text-slate' },
  credit_card: { icon: CreditCard, className: 'bg-plum/10 text-plum' },
  detected: { icon: Sparkles, className: 'bg-ochre/10 text-ochre' },
}

const eventLabels: Record<string, string> = {
  income: 'Income',
  transfer: 'Transfer',
  credit_card: 'Card payment',
  detected: 'Inferred',
  recurring: 'Recurring',
  commitment: 'Commitment',
}

interface EventDay {
  date: string
  events: ForecastEvent[]
}

export function CalendarPage() {
  const [daysPage, setDaysPage] = useState(1)
  const now = useSyncExternalStore(subscribe, getNow, getServerNow)
  const range = useMemo(
    () => (now === 0 ? null : {
      from: format(now, 'yyyy-MM-dd'),
      to: format(addDays(now, DAYS), 'yyyy-MM-dd'),
    }),
    [now],
  )

  const forecastQuery = useQuery({
    queryKey: ['forecast', { days: DAYS }],
    queryFn: () => api.forecast(range?.from ?? '', range?.to ?? ''),
    enabled: range !== null,
  })
  const remindersQuery = useQuery({
    queryKey: ['reminders'],
    queryFn: () => api.reminders(),
  })

  const forecast = forecastQuery.data?.data
  const pendingReminders = remindersQuery.data?.meta.pending_count ?? 0
  const days = useMemo<EventDay[]>(() => {
    const grouped = new Map<string, ForecastEvent[]>()

    for (const event of forecast?.events ?? []) {
      const events = grouped.get(event.date) ?? []
      events.push(event)
      grouped.set(event.date, events)
    }

    return [...grouped.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, events]) => ({ date, events }))
  }, [forecast])

  const totalPages = Math.max(1, Math.ceil(days.length / DAYS_PAGE_SIZE))
  const currentPage = Math.min(daysPage, totalPages)
  const visibleDays = days.slice(
    (currentPage - 1) * DAYS_PAGE_SIZE,
    currentPage * DAYS_PAGE_SIZE,
  )
  const isLoading = forecastQuery.isPending || remindersQuery.isPending

  if (isLoading) {
    return <CalendarLoading />
  }

  if (forecastQuery.isError || !forecast) {
    return (
      <Card>
        <EmptyState title="Could not load the calendar" description="Check that the API is running." />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Upcoming events" value={String(forecast.events.length)} icon={CalendarDays} tone="ink" />
        <Stat label="Payments out" value={formatMoney(forecast.projected_outflows_minor)} icon={ArrowUpRight} tone="ochre" />
        <Stat label="Income in" value={formatMoney(forecast.expected_income_minor)} icon={ArrowDownLeft} tone="emerald" />
        <Stat
          label="Reminder nudges"
          value={remindersQuery.isError ? '—' : String(pendingReminders)}
          icon={BellRing}
          tone="slate"
        />
      </div>

      {pendingReminders > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-slate/15 bg-surface/60 px-4 py-3 text-xs text-ink-muted">
          <BellRing className="mt-0.5 size-3.5 shrink-0 text-slate" />
          <p>
            <span className="font-medium text-ink">
              {pendingReminders} reminder{pendingReminders === 1 ? '' : 's'}
            </span>{' '}
            scheduled for these events. Reminders notify you; they do not add separate calendar entries.
          </p>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Upcoming schedule"
          subtitle={`${formatDate(forecast.from)} → ${formatDate(forecast.to)} · payments, income, transfers and inferred items`}
          action={(
            <Link
              href="/cash-flow"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
            >
              Manage obligations
              <ArrowUpRight className="size-3.5" />
            </Link>
          )}
        />

        <CardContent className="pt-3">
          {days.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="size-5" />}
              title="Nothing scheduled"
              description="No payments, income or transfers are expected in the next 30 days."
            />
          ) : (
            <>
              <div className="space-y-5">
                {visibleDays.map((day) => (
                  <section key={day.date}>
                    <div className="mb-2 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[0.68rem] uppercase tracking-[0.16em] text-ink-muted/70">
                          {formatDate(day.date, 'EEEE')}
                        </p>
                        <p className="text-sm font-medium text-ink">
                          {formatDate(day.date)} · {relativeDay(day.date)}
                        </p>
                      </div>
                      <p className="text-xs text-ink-muted tnum">
                        {day.events.length} event{day.events.length === 1 ? '' : 's'}
                      </p>
                    </div>

                    <ul className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line/60">
                      {day.events.map((event, index) => {
                        const style = eventStyles[event.kind] ?? {
                          icon: CalendarClock,
                          className: 'bg-surface-muted text-ink-muted',
                        }
                        const Icon = style.icon
                        const income = event.amount_minor > 0

                        return (
                          <li key={`${event.kind}-${event.reference_id}-${index}`} className="flex items-center gap-3 px-3 py-3">
                            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', style.className)}>
                              <Icon className="size-4" />
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-sm font-medium text-ink">{cleanTitle(event.title)}</p>
                                {event.kind === 'detected' ? <Badge tone="slate">Inferred</Badge> : null}
                                {event.status === 'estimated' ? <Badge tone="slate">Estimated</Badge> : null}
                                {event.status === 'planned' ? <Badge tone="ochre">Planned</Badge> : null}
                                {event.payment_strategy === 'full_balance' ? <Badge tone="emerald">Payoff</Badge> : null}
                                {event.due_on ? (
                                  <Badge tone="terracotta">Overdue since {formatDate(event.due_on, 'd MMM')}</Badge>
                                ) : null}
                              </div>
                              <p className="mt-0.5 truncate text-[0.7rem] text-ink-muted">
                                {eventLabels[event.kind] ?? titleCase(event.kind)}
                                {event.category ? ` · ${event.category}` : ''}
                                {event.account_name ? ` · ${event.account_name}` : ''}
                                {event.to_account_name ? ` → ${event.to_account_name}` : ''}
                              </p>
                            </div>

                            <div className="shrink-0 text-right">
                              <p className={cn('text-sm font-medium tnum', income ? 'text-emerald' : 'text-ink')}>
                                {income ? '+' : '−'}{formatMoney(Math.abs(event.amount_minor))}
                              </p>
                              <p className="mt-0.5 text-[0.65rem] text-ink-muted">
                                {income ? 'Expected in' : 'Due out'}
                              </p>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>

              <Pagination
                page={currentPage}
                totalPages={totalPages}
                total={days.length}
                label="days"
                onChange={setDaysPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function cleanTitle(title: string) {
  return title.replace(/ expected$/i, '')
}

function Stat({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string
  value: string
  icon: typeof CalendarDays
  tone: 'ochre' | 'terracotta' | 'slate' | 'ink' | 'emerald'
}) {
  const tones = {
    ochre: 'bg-ochre/10 text-ochre',
    terracotta: 'bg-terracotta/10 text-terracotta',
    slate: 'bg-slate/10 text-slate',
    ink: 'bg-forest/5 text-ink',
    emerald: 'bg-emerald/10 text-emerald',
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
    </Card>
  )
}
