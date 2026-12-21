import { ArrowUpRight, CalendarClock } from 'lucide-react'
import Link from 'next/link'
import type { UpcomingPayment } from '@/lib/finance/api'
import { formatDate, formatMoney, relativeDay, titleCase } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'

interface UpcomingPanelProps {
  payments: UpcomingPayment[]
}

export function UpcomingPanel({ payments }: UpcomingPanelProps) {
  return (
    <Card className="flex h-full min-h-0 flex-col overflow-hidden">
      <CardHeader
        className="shrink-0"
        title="Coming up"
        subtitle="Scheduled money in and out in the next 30 days"
        action={
          <Link
            href="/cash-flow"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            Timeline <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <CardContent className="flex min-h-0 flex-1 flex-col pt-3">
        {payments.length > 0 ? (
          <div className="subtle-scroll h-0 min-h-full flex-1 overflow-y-auto overscroll-contain">
            <ul className="divide-y divide-line/70">
              {payments.map((payment, index) => (
                <li key={`${payment.date}-${payment.title}-${index}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex w-11 shrink-0 flex-col items-center rounded-xl bg-surface-muted py-1.5">
                    <span className="font-display text-lg leading-none text-ink">{formatDate(payment.date, 'd')}</span>
                    <span className="mt-0.5 text-[0.6rem] uppercase tracking-wide text-ink-muted">
                      {formatDate(payment.date, 'MMM')}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-medium text-ink">{payment.title}</p>
                      {payment.kind === 'detected' ? (
                        <Badge tone="slate" className="shrink-0 px-1.5 py-0 text-[0.6rem]">
                          Inferred
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[0.7rem] text-ink-muted">
                      <CalendarClock className="size-3 shrink-0" />
                      {payment.due_on ? (
                        <span className="font-medium text-terracotta">
                          Overdue since {formatDate(payment.due_on, 'd MMM')}
                        </span>
                      ) : relativeDay(payment.date)} · {payment.account}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        'text-sm font-medium tnum',
                        payment.direction === 'in' ? 'text-emerald' : 'text-ink',
                      )}
                    >
                      {payment.direction === 'in' ? '+' : ''}
                      {formatMoney(payment.amount_minor)}
                    </p>
                    <p className="mt-0.5 text-[0.65rem] text-ink-muted">
                      {payment.direction === 'in' ? 'Expected income' : (payment.category ?? titleCase(payment.kind))}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState
            icon={<CalendarClock className="size-5" />}
            title="Nothing scheduled"
            description="No scheduled money in or out in the next 30 days."
          />
        )}
      </CardContent>
    </Card>
  )
}
