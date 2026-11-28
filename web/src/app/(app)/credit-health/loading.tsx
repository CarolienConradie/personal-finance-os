import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-full xl:col-span-2" titleWidth="w-32" subtitleWidth="w-56">
          <Skeleton className="h-[300px] w-full" />
        </PanelSkeleton>
        <div className="space-y-4">
          <PanelSkeleton titleWidth="w-28" subtitleWidth="w-48">
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </PanelSkeleton>
          <PanelSkeleton titleWidth="w-20" subtitleWidth="w-40">
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          </PanelSkeleton>
        </div>
      </div>

      <PanelSkeleton titleWidth="w-32" subtitleWidth="w-52">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
