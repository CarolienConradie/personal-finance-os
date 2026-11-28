'use client'

import { useMutation } from '@tanstack/react-query'
import { PiggyBank } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Input } from '@/components/legacy/ui/form'
import { api } from '@/lib/legacy/api'
import { parseRandInput, randInputValue } from '@/lib/legacy/format'

export function SavingsGoalField({
  initialMinor,
  defaultMinor,
}: {
  initialMinor: number | null
  defaultMinor: number
}) {
  const [value, setValue] = useState(() => randInputValue(initialMinor ?? defaultMinor))
  const router = useRouter()
  const save = useMutation({
    mutationFn: () => api.updateSettings({ savings_goal_minor: parseRandInput(value) ?? 0 }),
    onSuccess: () => {
      toast.success('Savings goal updated')
      router.refresh()
    },
    onError: () => toast.error('Could not save the savings goal'),
  })
  const reset = useMutation({
    mutationFn: () => api.updateSettings({ savings_goal_minor: null }),
    onSuccess: () => {
      toast.success('Savings goal reset to default')
      router.refresh()
    },
    onError: () => toast.error('Could not reset the savings goal'),
  })

  const dirty = (parseRandInput(value) ?? 0) !== (initialMinor ?? defaultMinor)

  return (
    <div className="flex items-center gap-3 border-b border-line/60 py-3.5 last:border-0">
      <PiggyBank className="size-4 shrink-0 text-ink-muted/60" strokeWidth={1.7} />
      <label className="min-w-0 flex-1">
        <span className="block text-sm text-ink-muted">Savings goal</span>
        <Input
          aria-label="Savings goal in rand"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          inputMode="decimal"
          className="mt-1.5 h-9 w-32"
        />
        <span className="mt-1 block text-[0.65rem] text-ink-muted">
          Default: {randInputValue(defaultMinor)} · 20% of average payslip
        </span>
      </label>
      <div className="flex shrink-0 gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={initialMinor === null || reset.isPending}
          onClick={() => {
            setValue(randInputValue(defaultMinor))
            reset.mutate()
          }}
        >
          {reset.isPending ? 'Resetting…' : 'Use default'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
