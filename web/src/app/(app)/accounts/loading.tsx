import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Skeleton className="h-10 w-32 rounded-full" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <PanelSkeleton titleWidth="w-32" subtitleWidth="w-52">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      </PanelSkeleton>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <PanelSkeleton key={index} className="h-52">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-4 h-8 w-36" />
            <Skeleton className="mt-4 h-2 w-full" />
          </PanelSkeleton>
        ))}
      </div>
    </div>
  )
}
