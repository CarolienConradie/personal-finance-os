'use client'

import { useQuery } from '@tanstack/react-query'
import { PiggyBank, ShieldCheck, Target } from 'lucide-react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Progress } from '@/components/ui/progress'
import SavingsLoading from '@/app/(app)/savings/loading'
import { api } from '@/lib/finance/api'
import { formatDate, formatMoney, formatPercent } from '@/lib/finance/format'

export function SavingsPage() {
  const savingsQuery = useQuery({
    queryKey: ['savings'],
    queryFn: api.savings,
  })
  const goalsQuery = useQuery({
    queryKey: ['goals'],
    queryFn: api.goals,
  })

  if (savingsQuery.isLoading) {
    return <SavingsLoading />
  }

  if (savingsQuery.isError || !savingsQuery.data) {
    return (
      <Card>
        <EmptyState title="Could not load savings" description="Check that the API is running." />
      </Card>
    )
  }

  const { accounts, tax_year: taxYear } = savingsQuery.data.data
  const goals = goalsQuery.data?.data ?? []
  const total = accounts.reduce((sum, account) => sum + account.balance_minor, 0)
  const interest = accounts.reduce((sum, account) => sum + account.tax_year_interest_minor, 0)
  const tfsaAccounts = accounts.filter((account) => account.product_type === 'tfsa')
  const annualPercent =
    taxYear && taxYear.tfsa_annual_limit_minor > 0
      ? (taxYear.tfsa_annual_contributions_minor / taxYear.tfsa_annual_limit_minor) * 100
      : 0

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="bg-forest p-6 text-white lg:col-span-2">
          <p className="text-[0.65rem] uppercase tracking-[0.2em] text-white/50">Savings & investments</p>
          <p className="mt-3 font-display text-[2.8rem] leading-none tnum">{formatMoney(total)}</p>
          <p className="mt-2 text-sm text-white/60">Across {accounts.length} dedicated savings accounts</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-white/5 p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-white/60">
                <span>TFSA annual allowance</span>
                <span>{formatPercent(annualPercent, 1)}</span>
              </div>
              <Progress value={annualPercent} tone="sage" trackClassName="bg-white/10" />
              <p className="mt-2 text-xs text-white/60 tnum">
                {formatMoney(taxYear?.tfsa_annual_contributions_minor ?? 0)} of{' '}
                {formatMoney(taxYear?.tfsa_annual_limit_minor ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl bg-white/5 p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-white/60">
                <span>TFSA accounts</span>
                <span>{tfsaAccounts.length}</span>
              </div>
              <p className="font-display text-2xl leading-none tnum">
                {formatMoney(tfsaAccounts.reduce((sum, account) => sum + account.balance_minor, 0))}
              </p>
              <p className="mt-2 text-xs text-white/60">
                {formatMoney(taxYear?.tfsa_annual_remaining_minor ?? 0)} annual room left
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-ochre/10 text-ochre">
            <ShieldCheck className="size-5" strokeWidth={1.8} />
          </span>
          <p className="mt-4 font-display text-2xl text-ink">Tax year {taxYear?.label}</p>
          <p className="mt-1 text-sm text-ink-muted">
            {formatMoney(taxYear?.tfsa_annual_remaining_minor ?? 0)} annual TFSA room still open.
          </p>
          <div className="mt-5 space-y-2 text-xs text-ink-muted">
            <div className="flex justify-between">
              <span>Annual limit</span>
              <span className="text-ink tnum">{formatMoney(taxYear?.tfsa_annual_limit_minor ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>Lifetime limit</span>
              <span className="text-ink tnum">{formatMoney(taxYear?.tfsa_lifetime_limit_minor ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>This year&apos;s interest</span>
              <span className="text-emerald tnum">
                {formatMoney(tfsaAccounts.reduce((sum, account) => sum + account.tax_year_interest_minor, 0))}
              </span>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Savings accounts"
          subtitle={
            taxYear
              ? `${formatMoney(interest, { decimals: 2 })} interest received this tax year (${formatDate(taxYear.starts_on)} to ${formatDate(taxYear.ends_on)})`
              : 'Interest-bearing vehicles and investment accounts'
          }
        />
        <CardContent className="pt-2">
          {accounts.length === 0 ? (
            <EmptyState icon={<PiggyBank className="size-5" />} title="No savings accounts" />
          ) : (
            <ul className="divide-y divide-line/60">
              {accounts.map((account) => (
                <li key={account.id} className="flex flex-wrap items-center gap-4 py-4 first:pt-2 last:pb-0">
                  <span
                    className="flex size-10 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: `${account.color ?? '#1f6f4a'}18`, color: account.color ?? '#1f6f4a' }}
                  >
                    <PiggyBank className="size-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">{account.name}</p>
                    <p className="text-xs text-ink-muted">
                      {account.institution} · {account.product_type_label ?? 'Savings'}
                    </p>
                  </div>
                  <div className="flex w-full justify-between gap-6 sm:w-auto sm:text-right">
                    <div>
                      <p className="text-xs text-ink-muted">Paid in this tax year</p>
                      <p className="font-medium text-ink tnum">{formatMoney(account.tax_year_contributions_minor)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Interest this tax year</p>
                      <p className="font-medium text-emerald tnum">
                        {formatMoney(account.tax_year_interest_minor, { decimals: 2 })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium text-ink tnum">{formatMoney(account.balance_minor)}</p>
                      {account.interest_rate_bps ? (
                        <p className="text-xs text-emerald">{(account.interest_rate_bps / 100).toFixed(2)}% p.a.</p>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Goals funded from savings"
          subtitle="What the balance is working towards"
          action={
            <Link href="/goals" className="text-xs font-medium text-emerald hover:text-forest">
              Manage goals
            </Link>
          }
        />
        <CardContent className="pt-2">
          {goals.length === 0 ? (
            <EmptyState icon={<Target className="size-5" />} title="No goals yet" />
          ) : (
            <div className="space-y-5">
              {goals.map((goal) => (
                <div key={goal.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-ink">{goal.name}</p>
                    <p className="text-xs text-ink-muted tnum">
                      {formatMoney(goal.current_minor)} / {formatMoney(goal.target_minor)}
                    </p>
                  </div>
                  <div className="mt-2">
                    <Progress value={goal.progress_percent} tone={goal.on_track ? 'emerald' : 'ochre'} />
                  </div>
                  <div className="mt-1.5 flex justify-between text-xs text-ink-muted">
                    <span>{formatPercent(goal.progress_percent, 1)} funded</span>
                    <Badge tone={goal.on_track ? 'emerald' : 'ochre'}>
                      {goal.on_track ? 'On track' : 'Needs attention'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
