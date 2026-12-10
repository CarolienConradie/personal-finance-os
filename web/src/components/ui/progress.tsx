import { cn } from '@/lib/finance/utils'

type ProgressTone = 'emerald' | 'ochre' | 'terracotta' | 'sage' | 'slate' | 'plum'

const tones: Record<ProgressTone, string> = {
  emerald: 'bg-emerald',
  ochre: 'bg-ochre',
  terracotta: 'bg-terracotta',
  sage: 'bg-sage',
  slate: 'bg-slate',
  plum: 'bg-plum',
}

interface ProgressProps {
  value: number
  tone?: ProgressTone
  className?: string
  trackClassName?: string
}

export function Progress({ value, tone = 'emerald', className, trackClassName }: ProgressProps) {
  const width = Math.max(0, Math.min(100, value))

  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-forest/8', trackClassName)}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', tones[tone], className)}
        style={{ width: `${width}%` }}
      />
    </div>
  )
}
