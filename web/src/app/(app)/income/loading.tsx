import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-full xl:col-span-2" titleWidth="w-28" subtitleWidth="w-52">
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-full" />
            ))}
          </div>
        </PanelSkeleton>
        <div className="space-y-4">
          <PanelSkeleton titleWidth="w-32" subtitleWidth="w-48">
            <Skeleton className="h-32 w-full" />
          </PanelSkeleton>
          <PanelSkeleton titleWidth="w-28" subtitleWidth="w-44">
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          </PanelSkeleton>
        </div>
      </div>
    </div>
  )
}
