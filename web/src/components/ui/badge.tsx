import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/finance/utils'

type BadgeTone = 'neutral' | 'emerald' | 'ochre' | 'terracotta' | 'slate' | 'plum'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-muted text-ink-muted ring-line',
  emerald: 'bg-emerald/10 text-emerald ring-emerald/15',
  ochre: 'bg-ochre/10 text-ochre ring-ochre/20',
  terracotta: 'bg-terracotta/10 text-terracotta ring-terracotta/20',
  slate: 'bg-slate/10 text-slate ring-slate/20',
  plum: 'bg-plum/10 text-plum ring-plum/20',
}

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
}

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.7rem] font-medium ring-1 ring-inset',
        tones[tone],
        className,
      )}
      {...props}
    />
  )
}
