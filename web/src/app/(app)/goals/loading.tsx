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

      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <PanelSkeleton key={index} className="min-h-[320px]">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-4 h-8 w-40" />
            <Skeleton className="mt-5 h-2 w-full" />
            <div className="mt-6 flex justify-between">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-24" />
            </div>
          </PanelSkeleton>
        ))}
      </div>
    </div>
  )
}
