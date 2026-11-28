'use client'

import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { IncomeVsExpensesPoint } from '@/lib/legacy/api'
import { axisTickStyle, chartTooltipLabelStyle, chartTooltipStyle } from '@/lib/legacy/chart'
import { formatMoney, formatMoneyCompact } from '@/lib/legacy/format'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'

interface CashFlowPanelProps {
  data: IncomeVsExpensesPoint[]
}

export function CashFlowPanel({ data }: CashFlowPanelProps) {
  const hasData = data.some((point) => point.income_minor > 0 || point.expenses_minor > 0)

  return (
    <Card className="h-full">
      <CardHeader
        title="Cash flow"
        subtitle="Income against real spending, excluding transfers"
        action={
          <Link
            href="/cash-flow"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            Forecast <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <div className="flex items-center gap-4 px-6 pt-5 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-emerald" /> Income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-ochre" /> Expenses
        </span>
      </div>

      <CardContent className="pt-4">
        {hasData ? (
          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 290 }}>
              <BarChart data={data} barGap={8} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e3ddd0" strokeDasharray="3 3" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTickStyle} dy={8} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={axisTickStyle}
                  width={52}
                  tickFormatter={(value) => formatMoneyCompact(Number(value))}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(31,111,74,0.05)' }}
                  contentStyle={chartTooltipStyle}
                  labelStyle={chartTooltipLabelStyle}
                  formatter={(value, name) => [formatMoney(Number(value)), name === 'income_minor' ? 'Income' : 'Expenses']}
                />
                <Bar dataKey="income_minor" fill="#1f6f4a" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="expenses_minor" fill="#c08a3e" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState title="No cash flow yet" description="Add a few transactions to see the shape of your month." />
        )}
      </CardContent>
    </Card>
  )
}
