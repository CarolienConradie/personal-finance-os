'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/finance/api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'

export function DemoWorkspaceBanner() {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const queryClient = useQueryClient()

  const reset = useMutation({
    mutationFn: api.resetWorkspace,
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      setOpen(false)
      toast.success('Demo data cleared. Your workspace is ready.')
      router.push('/accounts')
    },
    onError: () => toast.error('Could not reset the workspace. Please try again.'),
  })

  return (
    <>
      <div className="relative overflow-hidden rounded-panel border border-ochre/25 bg-gradient-to-r from-ochre/[0.09] via-surface to-surface p-5 shadow-panel sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-ochre/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-ochre/15 text-ochre">
              <Sparkles className="size-5" strokeWidth={1.8} />
            </span>
            <div>
              <p className="font-medium text-ink">You&apos;re exploring the demo workspace</p>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-muted">
                When you&apos;re ready, clear the sample accounts, transactions and plans so you can add your own. Your
                categories, tax-year rules and preferences stay exactly as they are.
              </p>
            </div>
          </div>
          <Button variant="secondary" className="shrink-0" onClick={() => setOpen(true)}>
            Start my workspace
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Start your own workspace?"
        description="This removes the demo accounts, transactions, budgets, goals, commitments, imports and credit scores. It cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={reset.isPending}>
              Keep exploring
            </Button>
            <Button variant="danger" onClick={() => reset.mutate()} disabled={reset.isPending}>
              {reset.isPending ? 'Clearing…' : 'Clear demo data'}
            </Button>
          </>
        }
      >
        <div className="rounded-2xl bg-sand/70 p-4 text-sm leading-relaxed text-ink-muted">
          <p className="font-medium text-ink">What stays</p>
          <p className="mt-1">Your category tree, South African tax-year limits and app preferences.</p>
          <p className="mt-3 font-medium text-ink">What goes</p>
          <p className="mt-1">All sample money movements and plans. You&apos;ll start with a clean ledger.</p>
        </div>
      </Dialog>
    </>
  )
}
