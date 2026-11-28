'use client'

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import type { SpendingCategory } from '@/lib/legacy/api'
import { chartTooltipStyle } from '@/lib/legacy/chart'
import { formatMoney, formatMoneyCompact } from '@/lib/legacy/format'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'

interface SpendingPanelProps {
  data: SpendingCategory[]
}

export function SpendingPanel({ data }: SpendingPanelProps) {
  const total = data.reduce((sum, item) => sum + item.amount_minor, 0)

  return (
    <Card className="h-full">
      <CardHeader title="Where it went" subtitle="This month, at category level" />

      <CardContent>
        {data.length > 0 ? (
          <>
            <div className="relative h-[190px]">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 360, height: 190 }}>
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="amount_minor"
                    isAnimationActive={false}
                    nameKey="name"
                    innerRadius={58}
                    outerRadius={82}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {data.map((entry) => (
                      <Cell key={entry.category_id} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={chartTooltipStyle}
                    formatter={(value, name) => [formatMoney(Number(value)), name]}
                  />
                </PieChart>
              </ResponsiveContainer>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[0.6rem] uppercase tracking-[0.18em] text-ink-muted/60">Spent</span>
                <span className="mt-1 font-display text-2xl text-ink tnum">{formatMoneyCompact(total)}</span>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {data.slice(0, 5).map((item) => (
                <div key={item.category_id} className="flex items-center gap-2.5">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{item.name}</span>
                  <span className="text-xs text-ink-muted tnum">
                    {total > 0 ? Math.round((item.amount_minor / total) * 100) : 0}%
                  </span>
                  <span className="w-20 text-right text-sm font-medium text-ink tnum">
                    {formatMoneyCompact(item.amount_minor)}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <EmptyState title="No spending yet" description="Categorised expenses will appear here." />
        )}
      </CardContent>
    </Card>
  )
}
