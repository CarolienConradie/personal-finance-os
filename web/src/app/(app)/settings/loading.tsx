import { PanelSkeleton, Skeleton } from '@/components/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <PanelSkeleton titleWidth="w-36" subtitleWidth="w-64">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <Skeleton className="size-12 shrink-0 rounded-2xl" />
            <div className="min-w-0 space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="h-7 w-16 rounded-full" />
          </div>
        </div>
      </PanelSkeleton>

      <div className="grid gap-4 lg:grid-cols-2">
        <PanelSkeleton titleWidth="w-24" subtitleWidth="w-56">
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-full" />
            ))}
            <div className="flex items-center gap-3 pt-1">
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-9 w-20 rounded-full" />
            </div>
            <div className="flex items-center gap-3 pt-1">
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-9 w-24 rounded-full" />
              <Skeleton className="h-9 w-24 rounded-full" />
            </div>
          </div>
        </PanelSkeleton>

        <PanelSkeleton titleWidth="w-20" subtitleWidth="w-48">
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-full" />
            ))}
          </div>
        </PanelSkeleton>

        <PanelSkeleton titleWidth="w-12" subtitleWidth="w-44">
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-full" />
            ))}
          </div>
        </PanelSkeleton>

        <PanelSkeleton titleWidth="w-28" subtitleWidth="w-72">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="h-7 w-32 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
        </PanelSkeleton>
      </div>
    </div>
  )
}
