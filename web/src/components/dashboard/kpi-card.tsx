import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/finance/utils'
import { Card } from '@/components/ui/card'

type Tone = 'emerald' | 'ochre' | 'terracotta' | 'slate' | 'plum' | 'sage'

const iconTones: Record<Tone, string> = {
  emerald: 'bg-emerald/10 text-emerald',
  ochre: 'bg-ochre/10 text-ochre',
  terracotta: 'bg-terracotta/10 text-terracotta',
  slate: 'bg-slate/10 text-slate',
  plum: 'bg-plum/10 text-plum',
  sage: 'bg-sage/15 text-emerald',
}

interface KpiCardProps {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon: LucideIcon
  tone?: Tone
  className?: string
  footerClassName?: string
  badge?: ReactNode
  children?: ReactNode
}

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'emerald',
  className,
  footerClassName,
  badge,
  children,
}: KpiCardProps) {
  return (
    <Card className={cn('p-5 transition hover:shadow-lift', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.68rem] font-medium uppercase tracking-[0.18em] text-ink-muted/75">{label}</p>
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', iconTones[tone])}>
          <Icon className="size-[1.05rem]" strokeWidth={1.8} />
        </span>
      </div>

      <p className="mt-4 font-display text-[2rem] leading-none text-ink tnum">{value}</p>

      <div className={cn('mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted', footerClassName)}>
        {badge}
        {hint ? <span>{hint}</span> : null}
      </div>

      {children}
    </Card>
  )
}
