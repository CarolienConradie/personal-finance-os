'use client'

import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Kpis, NetWorthPoint } from '@/lib/legacy/api'
import { formatMoney, formatMoneyCompact, formatRate } from '@/lib/legacy/format'
import { Card } from '@/components/legacy/ui/card'

interface NetWorthPanelProps {
  kpis: Kpis
  series: NetWorthPoint[]
  asOf: string
}

export function NetWorthPanel({ kpis, series, asOf }: NetWorthPanelProps) {
  const first = series[0]?.net_worth_minor ?? kpis.net_worth_minor
  const last = series[series.length - 1]?.net_worth_minor ?? kpis.net_worth_minor
  const change = last - first
  const changeRate = first !== 0 ? change / Math.abs(first) : 0
  const positive = change >= 0

  return (
    <Card className="relative h-full overflow-hidden p-6 sm:p-7">
      <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-emerald/10 blur-3xl" />

      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[0.68rem] font-medium uppercase tracking-[0.2em] text-ink-muted/75">Net worth</p>
          <p className="mt-3 font-display text-[2.9rem] leading-none tracking-tight text-ink tnum sm:text-[3.4rem]">
            {formatMoney(kpis.net_worth_minor)}
          </p>
          <p className="mt-2 text-xs text-ink-muted">Across the accounts you count, as of {asOf}</p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <span
            className={
              positive
                ? 'inline-flex items-center gap-1.5 rounded-full bg-emerald/10 px-3 py-1.5 text-xs font-medium text-emerald'
                : 'inline-flex items-center gap-1.5 rounded-full bg-terracotta/10 px-3 py-1.5 text-xs font-medium text-terracotta'
            }
          >
            {positive ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            {positive ? '+' : ''}
            {formatMoney(change)} · {formatRate(changeRate, 1)}
          </span>
          <span className="text-[0.68rem] uppercase tracking-[0.16em] text-ink-muted/60">Last 12 months</span>
        </div>
      </div>

      <div className="mt-6 h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 260 }}>
          <AreaChart data={series} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1f6f4a" stopOpacity={0.32} />
                <stop offset="100%" stopColor="#1f6f4a" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#657169', fontSize: 11 }}
              dy={8}
              interval="preserveStartEnd"
            />
            <YAxis
              hide
              domain={['dataMin - 2000000', 'dataMax + 2000000']}
              tickFormatter={(value) => formatMoneyCompact(Number(value))}
            />
            <Tooltip
              cursor={{ stroke: '#8fae91', strokeDasharray: '4 4' }}
              contentStyle={{
                borderRadius: 14,
                border: '1px solid #e3ddd0',
                background: '#fffdf8',
                fontSize: 12,
                boxShadow: '0 18px 40px -26px rgba(16,22,19,0.4)',
              }}
              labelStyle={{ color: '#657169', marginBottom: 4 }}
              formatter={(value) => [formatMoney(Number(value)), 'Net worth']}
            />
            <Area
              type="monotone"
              dataKey="net_worth_minor"
              isAnimationActive={false}
              stroke="#1f6f4a"
              strokeWidth={2.5}
              fill="url(#netWorthFill)"
              activeDot={{ r: 4, strokeWidth: 2, stroke: '#fffdf8' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line/70 pt-4">
        <Breakdown label="Assets" value={kpis.total_assets_minor} />
        <Breakdown label="Liabilities" value={kpis.total_liabilities_minor} />
        <Breakdown label="Liquid" value={kpis.liquid_minor} />
      </div>
    </Card>
  )
}

function Breakdown({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0">
      <p className="text-[0.65rem] uppercase tracking-[0.16em] text-ink-muted/60">{label}</p>
      <p className="mt-1 font-display text-base text-ink tnum sm:text-xl">{formatMoney(value)}</p>
    </div>
  )
}
