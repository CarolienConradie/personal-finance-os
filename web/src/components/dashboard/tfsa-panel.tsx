import { ArrowUpRight, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import type { TfsaSummary } from '@/lib/finance/api'
import { formatDate, formatMoney, formatPercent } from '@/lib/finance/format'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

interface TfsaPanelProps {
  taxYear: Pick<TfsaSummary, 'tax_year' | 'tax_year_starts_on' | 'tax_year_ends_on' | 'annual_contributions_minor' | 'annual_limit_minor' | 'lifetime_contributions_minor' | 'lifetime_limit_minor'> | null
}

export function TfsaPanel({ taxYear }: TfsaPanelProps) {
  const annual = taxYear?.annual_contributions_minor ?? 0
  const annualLimit = taxYear?.annual_limit_minor ?? 0
  const lifetime = taxYear?.lifetime_contributions_minor ?? 0
  const lifetimeLimit = taxYear?.lifetime_limit_minor ?? 0
  const label = taxYear?.tax_year ?? 'This tax year'
  const annualPercent = annualLimit > 0 ? (annual / annualLimit) * 100 : 0
  const lifetimePercent = lifetimeLimit > 0 ? (lifetime / lifetimeLimit) * 100 : 0

  return (
    <Card className="relative flex h-[24rem] flex-col overflow-hidden">
      <div className="pointer-events-none absolute -right-10 -top-16 size-40 rounded-full bg-ochre/10 blur-2xl" />
      <CardHeader
        title="Tax-free savings"
        subtitle={`TFSA allowance · ${label}`}
        action={
          <Link
            href="/savings"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            Details <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <CardContent className="flex-1">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-ochre/10 text-ochre">
            <ShieldCheck className="size-5" strokeWidth={1.8} />
          </span>
          <div>
            <p className="font-display text-2xl leading-none text-ink tnum">{formatMoney(annual)}</p>
            <p className="mt-1 text-xs text-ink-muted">contributed of {formatMoney(annualLimit)}</p>
          </div>
        </div>

        <div className="mt-4">
          <Progress value={annualPercent} tone="ochre" />
          <div className="mt-1.5 flex justify-between text-[0.68rem] text-ink-muted/70">
            <span>{formatPercent(annualPercent, 1)} of annual limit</span>
            <span>{formatMoney(Math.max(0, annualLimit - annual))} left</span>
          </div>
          {taxYear ? (
            <p className="mt-3 text-xs text-ink-muted">
              Tax year runs {formatDate(taxYear.tax_year_starts_on)} to{' '}
              <span className="font-medium text-ink">{formatDate(taxYear.tax_year_ends_on)}</span>
            </p>
          ) : null}
        </div>

        <div className="mt-5 border-t border-line/70 pt-4">
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="text-ink-muted">Lifetime contributions</span>
            <span className="text-ink tnum">{formatMoney(lifetime)}</span>
          </div>
          <Progress value={lifetimePercent} tone="sage" />
          <p className="mt-1.5 text-[0.68rem] text-ink-muted/70">
            {formatPercent(lifetimePercent, 1)} of {formatMoney(lifetimeLimit)} lifetime limit
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
