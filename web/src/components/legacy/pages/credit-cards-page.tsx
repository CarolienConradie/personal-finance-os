'use client'

import { useQuery } from '@tanstack/react-query'
import { CalendarClock, CreditCard } from 'lucide-react'
import { CreditCardStatementDialog } from '@/components/legacy/accounts/credit-card-statement-dialog'
import { Badge } from '@/components/legacy/ui/badge'
import { Card, CardContent } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { Progress } from '@/components/legacy/ui/progress'
import CreditCardsLoading from '@/app/(app)/credit-cards/loading'
import { api } from '@/lib/legacy/api'
import { formatDate, formatMoney, formatPercent } from '@/lib/legacy/format'

export function CreditCardsPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['credit-cards'],
    queryFn: api.creditCards,
  })

  const cards = data?.data ?? []
  const outstanding = cards.reduce((total, card) => total + card.outstanding_minor, 0)
  const limit = cards.reduce((total, card) => total + (card.account.credit_card_detail?.credit_limit_minor ?? 0), 0)
  const available = cards.reduce((total, card) => total + card.available_credit_minor, 0)
  const inCredit = cards.reduce((total, card) => total + card.credit_balance_minor, 0)

  if (isLoading) {
    return <CreditCardsLoading />
  }

  if (isError) {
    return (
      <Card>
        <EmptyState title="Could not load credit cards" description="Check that the API is running." />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">
            {outstanding === 0 && inCredit > 0 ? 'In credit' : 'Outstanding'}
          </p>
          {outstanding === 0 && inCredit > 0 ? (
            <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">
              +{formatMoney(inCredit, { decimals: 2 })}
            </p>
          ) : (
            <p className="mt-3 font-display text-3xl leading-none text-terracotta tnum">{formatMoney(outstanding)}</p>
          )}
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Total limit</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{formatMoney(limit)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Available credit</p>
          <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">{formatMoney(available)}</p>
        </Card>
      </div>

      {cards.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CreditCard className="size-5" />}
            title="No credit cards"
            description="Credit card accounts will appear here once added."
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {cards.map((card) => {
            const account = card.account
            const detail = account.credit_card_detail
            const util = card.utilisation_percent ?? 0
            const tone = util > 75 ? 'terracotta' : util > 40 ? 'ochre' : 'emerald'

            return (
              <Card key={account.id} className="overflow-hidden">
                <div
                  className="relative px-6 py-6 text-white"
                  style={{
                    background: `linear-gradient(135deg, ${account.color ?? '#1f3a3a'} 0%, #142823 100%)`,
                  }}
                >
                  <div className="pointer-events-none absolute -right-8 -top-12 size-40 rounded-full bg-white/5 blur-xl" />
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">{account.institution}</p>
                      <p className="mt-1 font-display text-xl">{account.name}</p>
                    </div>
                    <CreditCard className="size-7 text-white/60" strokeWidth={1.4} />
                  </div>
                  <p className="mt-8 font-mono text-sm tracking-[0.2em] text-white/70">
                    ···· ···· ···· {account.account_number_last4 ?? '••••'}
                  </p>
                  <div className="mt-5 flex items-end justify-between">
                    <div>
                      <p className="text-[0.6rem] uppercase tracking-[0.16em] text-white/40">
                        {card.outstanding_minor === 0 && card.credit_balance_minor > 0 ? 'In credit' : 'Outstanding'}
                      </p>
                      <p className="mt-1 font-display text-2xl leading-none tnum">
                        {card.outstanding_minor === 0 && card.credit_balance_minor > 0
                          ? `+${formatMoney(card.credit_balance_minor, { decimals: 2 })}`
                          : formatMoney(card.outstanding_minor)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[0.6rem] uppercase tracking-[0.16em] text-white/40">Due</p>
                      <p className="mt-1 text-sm text-white/80">
                        {card.next_payment_due_date ? formatDate(card.next_payment_due_date) : 'Not set'}
                      </p>
                    </div>
                  </div>
                </div>

                <CardContent>
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>{formatPercent(util, 1)} of limit used</span>
                    <span>{formatMoney(card.available_credit_minor)} available</span>
                  </div>
                  <div className="mt-2">
                    <Progress value={util} tone={tone} trackClassName="h-2.5" />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <CreditCardStatementDialog account={account} />
                    <Badge tone="neutral">Limit {formatMoney(detail?.credit_limit_minor ?? 0)}</Badge>
                    {detail?.next_statement_date ? (
                      <Badge tone="neutral">
                        <CalendarClock className="size-3" /> Statement {formatDate(detail.next_statement_date, 'd MMM')}
                      </Badge>
                    ) : null}
                    {detail?.interest_rate_bps ? (
                      <Badge tone="slate">Rate {(detail.interest_rate_bps / 100).toFixed(2)}%</Badge>
                    ) : null}
                  </div>

                  {card.recent_transactions.length > 0 ? (
                    <div className="mt-4 border-t border-line/70 pt-3">
                      <p className="text-[0.62rem] uppercase tracking-[0.16em] text-ink-muted/60">Recent activity</p>
                      <ul className="mt-2 space-y-1.5">
                        {card.recent_transactions.slice(0, 3).map((transaction) => (
                          <li key={transaction.id} className="flex items-center justify-between gap-3 text-xs">
                            <span className="truncate text-ink-muted">{transaction.description}</span>
                            <span className="shrink-0 text-ink tnum">{formatMoney(transaction.amount_minor, { decimals: 2 })}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
