'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { BudgetUsageMonth } from '@/lib/legacy/api'
import { axisTickStyle, chartTooltipLabelStyle, chartTooltipStyle } from '@/lib/legacy/chart'
import { formatMoney, formatMoneyCompact } from '@/lib/legacy/format'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'

interface BudgetUsagePanelProps {
  data: BudgetUsageMonth[]
}

export function BudgetUsagePanel({ data }: BudgetUsagePanelProps) {
  return (
    <Card>
      <CardHeader
        title="Budget usage"
        subtitle="Each month against the plan it actually ran on"
      />
      <CardContent className="pt-2">
        <div className="flex flex-wrap items-center gap-4 px-1 pt-3 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-sage" /> Budget
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald" /> Spent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-terracotta" /> Over budget
          </span>
        </div>

        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 260 }}>
            <BarChart data={data} barGap={6} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#e3ddd0" strokeDasharray="3 3" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTickStyle} dy={8} />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={axisTickStyle}
                width={56}
                tickFormatter={(value) => formatMoneyCompact(Number(value))}
              />
              <Tooltip
                cursor={{ fill: 'rgba(31,111,74,0.05)' }}
                contentStyle={chartTooltipStyle}
                labelStyle={chartTooltipLabelStyle}
                formatter={(value, name) => [
                  formatMoney(Number(value)),
                  name === 'planned_minor' ? 'Budget' : 'Spent',
                ]}
                labelFormatter={(label) => {
                  const point = data.find((item) => item.label === label)
                  if (!point) return label
                  if (point.planned_minor === null) return `${label} · no plan saved yet`
                  const plan = point.plan_from_month && point.plan_from_month !== point.month
                    ? ` · ${point.plan_from_month} plan`
                    : ''
                  return `${label} · ${point.used_percent.toFixed(1)}% used${plan}`
                }}
              />
              <Bar dataKey="planned_minor" fill="#8fae91" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              <Bar dataKey="actual_minor" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false}>
                {data.map((point) => (
                  <Cell
                    key={point.month}
                    fill={point.used_percent > 100 ? '#a65a4a' : '#1f6f4a'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <p className="mt-3 text-xs text-ink-muted">
          The current month counts spending up to today. Each month is measured against the plan that
          was in force then, so changing your envelopes only affects this month onwards. Months that
          ran before your first plan show spending alone.
        </p>
      </CardContent>
    </Card>
  )
}
