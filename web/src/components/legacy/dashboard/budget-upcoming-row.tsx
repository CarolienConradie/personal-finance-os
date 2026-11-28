'use client'

import { useEffect, useRef } from 'react'
import type { BudgetSummary, UpcomingPayment } from '@/lib/legacy/api'
import { BudgetPanel } from '@/components/legacy/dashboard/budget-panel'
import { UpcomingPanel } from '@/components/legacy/dashboard/upcoming-panel'

interface BudgetUpcomingRowProps {
  budget: BudgetSummary | null
  upcoming: UpcomingPayment[]
}

export function BudgetUpcomingRow({ budget, upcoming }: BudgetUpcomingRowProps) {
  const budgetRef = useRef<HTMLDivElement>(null)
  const upcomingRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const budgetElement = budgetRef.current
    const upcomingElement = upcomingRef.current

    if (!budgetElement || !upcomingElement) return

    const syncHeight = () => {
      upcomingElement.style.height = `${budgetElement.offsetHeight}px`
    }

    syncHeight()

    const observer = new ResizeObserver(syncHeight)
    observer.observe(budgetElement)

    return () => observer.disconnect()
  }, [])

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div ref={budgetRef} className="min-w-0">
        <BudgetPanel budget={budget} />
      </div>
      <div ref={upcomingRef} className="min-w-0 overflow-hidden">
        <UpcomingPanel payments={upcoming} />
      </div>
    </div>
  )
}
