import { PanelSkeleton, Skeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <PanelSkeleton titleWidth="w-40" subtitleWidth="w-56">
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
        <div className="mt-6 flex justify-between">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-9 w-28" />
        </div>
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-32" subtitleWidth="w-64">
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-6 w-28" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-5 h-16 w-full" />
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-24" subtitleWidth="w-48">
        <div className="space-y-3">
          {Array.from({ length: 7 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-16" />
              </div>
              <Skeleton className="h-2 w-full" />
            </div>
          ))}
        </div>
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-44" subtitleWidth="w-64">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-8 w-24 rounded-full" />
            </div>
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
