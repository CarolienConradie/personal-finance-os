import { formatMoney } from '@/lib/finance/format'
import { Progress } from '@/components/ui/progress'

interface SpendableBudgetBarProps {
  spendable: number
  /** What is left in the budget before commitments, since this money still has to pay those. */
  budgetLeft: number
}

/**
 * Spendable money set against the rest of the month's budget. With enough, the bar is the
 * money, split into what the budget needs and what is extra. Without, it is the budget,
 * split into what the money covers and what is short.
 */
export function SpendableBudgetBar({ spendable, budgetLeft }: SpendableBudgetBarProps) {
  if (budgetLeft <= 0) return null

  const extra = spendable - budgetLeft
  const enough = extra >= 0
  const filled = enough ? budgetLeft / spendable : spendable / budgetLeft

  return (
    <div className="mt-4">
      <Progress
        value={filled * 100}
        tone={enough ? 'ochre' : 'emerald'}
        className="rounded-none"
        trackClassName={enough ? 'bg-emerald' : 'bg-terracotta'}
      />
      <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[0.68rem] text-ink-muted tnum">
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${enough ? 'bg-ochre' : 'bg-emerald'}`} />
          {enough
            ? `${formatMoney(budgetLeft)} left in budget`
            : `Covers ${formatMoney(Math.max(0, spendable))} of ${formatMoney(budgetLeft)} budget`}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${enough ? 'bg-emerald' : 'bg-terracotta'}`} />
          {formatMoney(Math.abs(extra))} {enough ? 'extra' : 'short'}
        </span>
      </div>
    </div>
  )
}
