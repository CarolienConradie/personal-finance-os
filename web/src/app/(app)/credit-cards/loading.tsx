import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <PanelSkeleton titleWidth="w-28" subtitleWidth="w-56">
        <div className="grid gap-5 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-2 w-full" />
              {Array.from({ length: 3 }).map((_, row) => (
                <Skeleton key={row} className="h-4 w-full" />
              ))}
            </div>
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
