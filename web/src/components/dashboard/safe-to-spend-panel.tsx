import type { Kpis } from '@/lib/finance/api'
import { formatMoney } from '@/lib/finance/format'
import { safeToSpend, type SafeToSpend } from '@/lib/finance/safe-to-spend'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

const sources: Record<SafeToSpend['limited_by'], string> = {
  budget: 'Goes by your budget, which is less than the money you have.',
  money: 'Goes by the money you have, which is less than what is left in your budget.',
  no_budget: 'Goes by the money you have, as there is no budget yet.',
}

interface SafeToSpendPanelProps {
  kpis: Kpis
  month: string
}

export function SafeToSpendPanel({ kpis, month }: SafeToSpendPanelProps) {
  const safe = safeToSpend(kpis)
  const daysLeft = Math.max(1, kpis.budget_days_left)
  const days = `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in ${month}`

  return (
    <Card className="grid gap-6 bg-forest p-6 text-white sm:p-7 lg:grid-cols-2 lg:items-center lg:gap-10">
      <div>
        <h2 className="text-[0.68rem] font-medium uppercase tracking-[0.2em] text-white/70">Safe to spend</h2>
        <p className="mt-3 font-display text-[2.9rem] leading-none tracking-tight tnum sm:text-[3.4rem]">
          {formatMoney(safe.amount_minor)}
        </p>
        <p className="mt-3 text-sm text-white/80 tnum">
          {safe.short_minor > 0
            ? `${formatMoney(safe.short_minor)} short for the bills still to come · ${days}`
            : `About ${formatMoney(Math.floor(safe.amount_minor / daysLeft))} a day · ${days}`}
        </p>
      </div>

      <div>
        {safe.starting_minor > 0 ? (
          <Progress
            value={(safe.bills_minor / safe.starting_minor) * 100}
            tone="ochre"
            className="rounded-none"
            trackClassName="h-2.5 bg-sage"
          />
        ) : null}
        <dl className="mt-3 space-y-1.5 text-sm tnum">
          <Row dot="bg-ochre" label="Bills still to come" value={safe.bills_minor} />
          <Row dot="bg-sage" label="Safe to spend" value={safe.amount_minor} />
        </dl>
        <p className="mt-3 text-xs text-white/70">{sources[safe.limited_by]}</p>
      </div>
    </Card>
  )
}

function Row({ dot, label, value }: { dot: string; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="flex items-center gap-2 text-white/80">
        <span className={`size-2 rounded-full ${dot}`} />
        {label}
      </dt>
      <dd>{formatMoney(value)}</dd>
    </div>
  )
}
