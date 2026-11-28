'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import AccountsLoading from './accounts/loading'
import BudgetLoading from './budget/loading'
import CalendarLoading from './calendar/loading'
import CashFlowLoading from './cash-flow/loading'
import CreditCardsLoading from './credit-cards/loading'
import CreditHealthLoading from './credit-health/loading'
import GoalsLoading from './goals/loading'
import ImportsLoading from './imports/loading'
import IncomeLoading from './income/loading'
import ReportsLoading from './reports/loading'
import SavingsLoading from './savings/loading'
import SettingsLoading from './settings/loading'
import TransactionsLoading from './transactions/loading'
import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

function DashboardLoading() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-7 w-36 rounded-full" />
        <Skeleton className="h-7 w-56 rounded-full" />
        <Skeleton className="h-7 w-48 rounded-full" />
        <Skeleton className="h-7 w-32 rounded-full" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-full xl:col-span-2" titleWidth="w-28" subtitleWidth="w-64">
          <Skeleton className="h-[260px] w-full" />
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </PanelSkeleton>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <StatSkeleton />
          <StatSkeleton />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <PanelSkeleton titleWidth="w-24" subtitleWidth="w-72">
        <Skeleton className="h-12 w-full" />
      </PanelSkeleton>

      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-full xl:col-span-2" titleWidth="w-28" subtitleWidth="w-64">
          <Skeleton className="h-[290px] w-full" />
        </PanelSkeleton>
        <PanelSkeleton className="h-full" titleWidth="w-32" subtitleWidth="w-48">
          <Skeleton className="h-[190px] w-full" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-full" />
            ))}
          </div>
        </PanelSkeleton>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <PanelSkeleton>
          <Skeleton className="h-64 w-full" />
        </PanelSkeleton>
        <PanelSkeleton>
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        </PanelSkeleton>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <PanelSkeleton key={index}>
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, row) => (
                <Skeleton key={row} className="h-10 w-full" />
              ))}
            </div>
          </PanelSkeleton>
        ))}
      </div>
    </div>
  )
}

export default function Loading() {
  const pathname = (usePathname() ?? '/').replace(/\/$/, '') || '/'

  const skeletons: Record<string, ReactNode> = {
    '/transactions': <TransactionsLoading />,
    '/imports': <ImportsLoading />,
    '/budget': <BudgetLoading />,
    '/accounts': <AccountsLoading />,
    '/credit-cards': <CreditCardsLoading />,
    '/income': <IncomeLoading />,
    '/savings': <SavingsLoading />,
    '/goals': <GoalsLoading />,
    '/calendar': <CalendarLoading />,
    '/reports': <ReportsLoading />,
    '/credit-health': <CreditHealthLoading />,
    '/cash-flow': <CashFlowLoading />,
    '/settings': <SettingsLoading />,
  }

  return skeletons[pathname] ?? <DashboardLoading />
}
