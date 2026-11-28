import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <PanelSkeleton titleWidth="w-48" subtitleWidth="w-72">
        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <div className="space-y-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-56 w-full" />
        </div>
        <Skeleton className="mt-5 h-12 w-full" />
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-32" subtitleWidth="w-52">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
