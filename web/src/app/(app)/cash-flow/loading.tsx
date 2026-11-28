import { PanelSkeleton, Skeleton, StatSkeleton } from '@/components/legacy/ui/skeleton'

export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-64 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
        </div>
        <Skeleton className="h-9 w-48 rounded-full" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <StatSkeleton key={index} />
        ))}
      </div>

      <PanelSkeleton titleWidth="w-40" subtitleWidth="w-72">
        <Skeleton className="h-[360px] w-full" />
      </PanelSkeleton>

      <PanelSkeleton titleWidth="w-36" subtitleWidth="w-64">
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      </PanelSkeleton>

      <PanelSkeleton className="min-h-[900px]" titleWidth="w-36" subtitleWidth="w-52">
        <div className="space-y-3">
          {Array.from({ length: 12 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      </PanelSkeleton>

      <PanelSkeleton className="min-h-[520px]" titleWidth="w-32" subtitleWidth="w-60">
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
        <div className="mt-5 space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      </PanelSkeleton>
    </div>
  )
}
