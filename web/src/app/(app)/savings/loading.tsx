import { PanelSkeleton, Skeleton } from '@/components/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelSkeleton className="min-h-56 lg:col-span-2" titleWidth="w-44" subtitleWidth="w-64">
          <Skeleton className="h-10 w-48" />
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </PanelSkeleton>
        <PanelSkeleton className="min-h-56" titleWidth="w-32" subtitleWidth="w-48">
          <div className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-32" />
          </div>
        </PanelSkeleton>
      </div>

      <PanelSkeleton titleWidth="w-36" subtitleWidth="w-52">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-44" subtitleWidth="w-60">
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-20" />
              </div>
              <Skeleton className="h-2 w-full" />
            </div>
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
