import type { ReactNode } from 'react'
import { cn } from '@/lib/finance/utils'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('max-w-full animate-pulse rounded-2xl bg-forest/8', className)} />
}

export function StatSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('rounded-panel border border-line/80 bg-surface p-5 shadow-panel', className)}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-4 h-8 w-32" />
      <Skeleton className="mt-3 h-3 w-20" />
    </div>
  )
}

export function PanelSkeleton({
  className,
  titleWidth = 'w-32',
  subtitleWidth = 'w-52',
  children,
}: {
  className?: string
  titleWidth?: string
  subtitleWidth?: string
  children: ReactNode
}) {
  return (
    <div className={cn('rounded-panel border border-line/80 bg-surface shadow-panel', className)}>
      <div className="px-6 pt-6">
        <Skeleton className={cn('h-5', titleWidth)} />
        <Skeleton className={cn('mt-2 h-3', subtitleWidth)} />
      </div>
      <div className="px-6 pb-6 pt-5">{children}</div>
    </div>
  )
}

export function RowsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton key={index} className="h-12 w-full" />
      ))}
    </div>
  )
}
