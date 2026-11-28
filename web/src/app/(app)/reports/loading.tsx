import { PanelSkeleton, Skeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <PanelSkeleton titleWidth="w-32" subtitleWidth="w-56">
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-28" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-5 h-3 w-56" />
      </PanelSkeleton>

      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-full xl:col-span-2" titleWidth="w-28" subtitleWidth="w-60">
          <Skeleton className="h-[300px] w-full" />
        </PanelSkeleton>
        <PanelSkeleton className="h-full" titleWidth="w-32" subtitleWidth="w-48">
          <Skeleton className="h-[190px] w-full" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-full" />
            ))}
          </div>
        </PanelSkeleton>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <PanelSkeleton titleWidth="w-40" subtitleWidth="w-52">
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        </PanelSkeleton>
        <PanelSkeleton titleWidth="w-32" subtitleWidth="w-48">
          <Skeleton className="h-56 w-full" />
        </PanelSkeleton>
      </div>

      <PanelSkeleton titleWidth="w-28" subtitleWidth="w-56">
        <Skeleton className="h-[260px] w-full" />
      </PanelSkeleton>
    </div>
  )
}
