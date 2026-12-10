import { Info, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { DashboardAlert } from '@/lib/finance/api'
import { cn } from '@/lib/finance/utils'

const styles = {
  info: {
    wrapper: 'border-slate/15 bg-slate/5 text-slate',
    icon: Info,
  },
  warning: {
    wrapper: 'border-ochre/20 bg-ochre/8 text-ochre',
    icon: TriangleAlert,
  },
  danger: {
    wrapper: 'border-terracotta/20 bg-terracotta/8 text-terracotta',
    icon: ShieldAlert,
  },
}

export function AlertsPanel({ alerts }: { alerts: DashboardAlert[] }) {
  if (alerts.length === 0) return null

  return (
    <div className="space-y-2">
      {alerts.map((alert, index) => {
        const style = styles[alert.severity] ?? styles.info
        const Icon = style.icon

        return (
          <div
            key={`${alert.type}-${index}`}
            className={cn('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm', style.wrapper)}
          >
            <Icon className="mt-0.5 size-4 shrink-0" strokeWidth={1.9} />
            <p className="leading-relaxed">{alert.message}</p>
          </div>
        )
      })}
    </div>
  )
}
