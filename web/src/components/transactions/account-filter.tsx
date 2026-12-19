'use client'

import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { accountFilterLabel, filterAccountOrder, toggleAccountId } from '@/lib/finance/account-filter'
import { api } from '@/lib/finance/api'
import { cn } from '@/lib/finance/utils'

interface AccountFilterProps {
  value: number[]
  onChange: (accountIds: number[]) => void
}

/** Picks which accounts the transactions list shows. Nothing picked shows them all. */
export function AccountFilter({ value, onChange }: AccountFilterProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const headingId = useId()

  // Closed accounts too: their transactions are still in the list.
  const { data, isLoading, isError } = useQuery({
    queryKey: ['accounts', 'all'],
    queryFn: () => api.allAccounts(),
  })
  const accounts = filterAccountOrder(data?.data ?? [])
  const label = accountFilterLabel(value, accounts)

  // Next.js keeps a page alive while you are elsewhere; come back to it closed.
  useLayoutEffect(() => () => setOpen(false), [])

  useEffect(() => {
    if (!open) return

    function closeIfOutside(event: Event) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }

    document.addEventListener('pointerdown', closeIfOutside)
    document.addEventListener('focusin', closeIfOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside)
      document.removeEventListener('focusin', closeIfOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Filter by account: ${label}`}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'relative h-11 w-full rounded-full border bg-surface pl-4 pr-10 text-left text-sm text-ink outline-none transition focus:border-emerald/50 sm:w-52',
          value.length > 0 ? 'border-emerald/50' : 'border-line',
        )}
      >
        <span className="block truncate">{label}</span>
        <ChevronDown
          className={cn(
            'pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted/60 transition',
            open && 'rotate-180',
          )}
        />
      </button>

      {open ? (
        <div
          id={panelId}
          className="absolute inset-x-0 z-20 mt-2 rounded-2xl border border-line/80 bg-surface p-2 shadow-lift sm:left-auto sm:w-72"
        >
          <div role="group" aria-labelledby={headingId}>
            <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
              <p id={headingId} className="text-[0.65rem] uppercase tracking-[0.14em] text-ink-muted/60">
                Accounts
              </p>
              {value.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange([])
                    // This button goes once nothing is picked, so keep focus in the panel.
                    listRef.current?.querySelector('input')?.focus()
                  }}
                  className="rounded-full px-2 py-0.5 text-xs text-emerald transition hover:bg-emerald/10"
                >
                  Show all
                </button>
              ) : null}
            </div>

            {isLoading ? (
              <p className="px-2.5 py-2 text-sm text-ink-muted">Loading accounts…</p>
            ) : isError ? (
              <p className="px-2.5 py-2 text-sm text-ink-muted">Could not load accounts.</p>
            ) : accounts.length === 0 ? (
              <p className="px-2.5 py-2 text-sm text-ink-muted">No accounts yet.</p>
            ) : (
              <div ref={listRef} className="max-h-72 overflow-y-auto">
                {accounts.map((account) => (
                  <label
                    key={account.id}
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-ink transition hover:bg-surface-muted"
                  >
                    <input
                      type="checkbox"
                      checked={value.includes(account.id)}
                      onChange={() => onChange(toggleAccountId(value, account.id))}
                      className="size-4 shrink-0 accent-emerald"
                    />
                    <span className="min-w-0 flex-1 truncate">{account.name}</span>
                    <span className="shrink-0 text-[0.68rem] text-ink-muted">
                      {account.is_active ? account.type_label : 'Closed'}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
