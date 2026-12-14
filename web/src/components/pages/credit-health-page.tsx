'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, Minus, ShieldCheck, Trash2, TrendingUp } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Input, Textarea } from '@/components/ui/form'
import CreditHealthLoading from '@/app/(app)/credit-health/loading'
import { api, type CreditScoreBand } from '@/lib/finance/api'
import { axisTickStyle, chartTooltipLabelStyle, chartTooltipStyle } from '@/lib/finance/chart'
import { formatDate } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'

const toneStyles: Record<string, string> = {
  terracotta: 'bg-terracotta',
  ochre: 'bg-ochre',
  slate: 'bg-slate',
  emerald: 'bg-emerald',
}

export function CreditHealthPage() {
  const queryClient = useQueryClient()
  const [score, setScore] = useState('')
  const [recordedOn, setRecordedOn] = useState(todayKey)
  const [notes, setNotes] = useState('')

  const { data, isLoading, isError } = useQuery({
    queryKey: ['credit-scores'],
    queryFn: api.creditScores,
  })

  const credit = data?.data
  const sameDayReading = credit?.history.find((entry) => entry.recorded_on === recordedOn) ?? null

  const logScore = useMutation({
    mutationFn: () =>
      api.storeCreditScore({
        score: Number(score),
        recorded_on: recordedOn,
        notes: notes.trim() || null,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['credit-scores'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
      setScore('')
      setNotes('')
      setRecordedOn(todayKey())
    },
    onError: () => toast.error('Could not save the score. Use a number between 0 and 740.'),
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCreditScore(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['credit-scores'] })
      toast.success('Reading removed')
    },
    onError: () => toast.error('Could not remove that reading'),
  })

  if (isLoading) {
    return <CreditHealthLoading />
  }

  if (isError || !credit) {
    return (
      <Card>
        <EmptyState title="Could not load credit health" description="Check that the API is running." />
      </Card>
    )
  }

  const latest = credit.latest
  // Plot each reading at its real date, so gaps between checks show as gaps.
  const history = credit.history.map((entry) => ({
    ...entry,
    time: parseISO(entry.recorded_on).getTime(),
  }))
  const activeBand = latest ? credit.bands.find((band) => band.key === latest.band) : null

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald via-sage to-ochre" />
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Latest score</p>
          <p className="mt-3 font-display text-5xl leading-none text-ink tnum">{latest?.score ?? '—'}</p>
          <p className="mt-2 text-xs text-ink-muted">{latest ? `Experian Sigma · out of ${credit.scale.max}` : 'Not logged yet'}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Movement</p>
          <div className={cn('mt-3 flex items-baseline gap-2', changeTone(credit.change))}>
            <ChangeIcon change={credit.change} />
            <p className="font-display text-3xl leading-none tnum">
              {credit.change === null ? '—' : `${credit.change > 0 ? '+' : ''}${credit.change}`}
            </p>
          </div>
          <p className="mt-2 text-xs text-ink-muted">Since the previous reading</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Average</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{credit.average ?? '—'}</p>
          <p className="mt-2 text-xs text-ink-muted">Across {credit.history.length} logged reading{credit.history.length === 1 ? '' : 's'}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Rating band</p>
          <Badge tone={(activeBand?.tone ?? 'neutral') as 'emerald' | 'ochre' | 'slate' | 'terracotta' | 'neutral'} className="mt-3">
            <ShieldCheck className="size-3.5" />
            {latest?.band_label ?? 'Waiting for a score'}
          </Badge>
          <p className="mt-2 text-xs text-ink-muted">ClearScore&apos;s Experian Sigma bands</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Score history"
            subtitle="A manual snapshot each time you check your score"
            action={<Badge tone="neutral">0 – 740</Badge>}
          />
          <CardContent>
            {history.length === 0 ? (
              <EmptyState
                icon={<TrendingUp className="size-5" />}
                title="No readings yet"
                description="Log your score from ClearScore, Experian or your bank to start the trend."
              />
            ) : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 280 }}>
                  <LineChart data={history} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#e3ddd0" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="time"
                      type="number"
                      scale="time"
                      domain={['dataMin', 'dataMax']}
                      tickFormatter={(time: number) => format(time, 'd MMM')}
                      padding={{ left: 16, right: 16 }}
                      axisLine={false}
                      tickLine={false}
                      tick={axisTickStyle}
                      dy={8}
                    />
                    <YAxis domain={[0, 740]} axisLine={false} tickLine={false} tick={axisTickStyle} width={36} />
                    <Tooltip
                      contentStyle={chartTooltipStyle}
                      labelStyle={chartTooltipLabelStyle}
                      labelFormatter={(time) => format(Number(time), 'd MMM yyyy')}
                      formatter={(value) => [`${Number(value)} / 740`, 'Score']}
                    />
                    <Line
                      type="monotone"
                      dataKey="score"
                      isAnimationActive={false}
                      stroke="#1f6f4a"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#1f6f4a', strokeWidth: 0 }}
                      activeDot={{ r: 6, fill: '#0d2a20', strokeWidth: 0 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Log a score" subtitle="Copy the number from your credit report" />
            <CardContent>
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  // Decided before saving: once the list reloads, the new reading is a same-day match too.
                  const message = sameDayReading ? 'Reading replaced' : 'Credit score logged'
                  logScore.mutate(undefined, { onSuccess: () => toast.success(message) })
                }}
              >
                <Field label="Score" hint="Experian Sigma is scored out of 740.">
                  <Input
                    value={score}
                    onChange={(event) => setScore(event.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                    placeholder="641"
                    inputMode="numeric"
                    required
                  />
                </Field>
                <Field
                  label="Date checked"
                  hint={
                    sameDayReading ? (
                      <span className="text-terracotta">
                        You already logged {sameDayReading.score} on this day. Saving replaces it.
                      </span>
                    ) : null
                  }
                >
                  <Input
                    type="date"
                    value={recordedOn}
                    max={todayKey()}
                    onChange={(event) => setRecordedOn(event.target.value)}
                    required
                  />
                </Field>
                <Field label="Note (optional)">
                  <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-20" placeholder="What changed?" />
                </Field>
                <Button type="submit" className="w-full" disabled={logScore.isPending || Number(score) > 740}>
                  {logScore.isPending ? 'Saving…' : sameDayReading ? 'Replace reading' : 'Save reading'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader title="Bands" subtitle="Where your score sits" />
            <CardContent className="pt-2">
              <div className="space-y-2">
                {credit.bands.map((band) => (
                  <BandRow key={band.key} band={band} active={band.key === latest?.band} />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader title="Logged readings" subtitle="Delete a reading if you entered it by mistake" />
        <CardContent className="pt-2">
          {credit.history.length === 0 ? (
            <p className="py-4 text-sm text-ink-muted">No readings yet.</p>
          ) : (
            <ul className="divide-y divide-line/60">
              {[...credit.history].reverse().map((entry) => (
                <li key={entry.id} className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-emerald/10 font-display text-sm text-emerald tnum">
                    {entry.score}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">{entry.band_label}</p>
                    <p className="text-xs text-ink-muted">
                      {formatDate(entry.recorded_on)} · {entry.notes || entry.bureau}
                    </p>
                  </div>
                  <Badge tone="neutral">{entry.bureau}</Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-9 px-0 text-ink-muted hover:text-terracotta"
                    onClick={() => remove.mutate(entry.id)}
                    disabled={remove.isPending}
                    aria-label="Delete reading"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function todayKey() {
  return format(new Date(), 'yyyy-MM-dd')
}

function BandRow({ band, active }: { band: CreditScoreBand; active: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition',
        active ? 'bg-surface-muted ring-1 ring-inset ring-line' : 'text-ink-muted',
      )}
    >
      <span className={cn('size-2.5 rounded-full', toneStyles[band.tone] ?? 'bg-slate')} />
      <span className={cn('flex-1', active ? 'font-medium text-ink' : '')}>{band.label}</span>
      <span className="text-xs tnum text-ink-muted">
        {band.min}–{band.max}
      </span>
    </div>
  )
}

function ChangeIcon({ change }: { change: number | null }) {
  if (change === null || change === 0) return <Minus className="size-5 text-ink-muted" />
  return change > 0 ? <ArrowUpRight className="size-5 text-emerald" /> : <ArrowDownRight className="size-5 text-terracotta" />
}

function changeTone(change: number | null) {
  if (change === null || change === 0) return 'text-ink-muted'
  return change > 0 ? 'text-emerald' : 'text-terracotta'
}
