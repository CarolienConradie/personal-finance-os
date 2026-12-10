'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Sprout, X } from 'lucide-react'
import { logoutAction } from '@/app/actions/auth'
import { cn } from '@/lib/finance/utils'
import { navGroups } from './nav'

interface SidebarProps {
  open: boolean
  onClose: () => void
}

export function Sidebar({ open, onClose }: SidebarProps) {
  const pathname = usePathname()

  return (
    <>
      <div
        aria-hidden="true"
        className={cn(
          'fixed inset-0 z-40 bg-forest/40 backdrop-blur-sm transition-opacity lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
      />

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-72 flex-col overflow-hidden bg-forest text-white transition-transform duration-300 lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="pointer-events-none absolute -right-24 -top-20 size-64 rounded-full bg-emerald/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-72 rounded-full bg-ochre/10 blur-3xl" />

        <div className="relative flex items-center justify-between px-6 pb-8 pt-7">
          <Link href="/" className="group flex items-center gap-3" onClick={onClose}>
            <span className="flex size-11 items-center justify-center rounded-2xl bg-white/10 text-sage ring-1 ring-white/10 transition group-hover:bg-white/15">
              <Sprout className="size-5" strokeWidth={1.8} />
            </span>
            <span>
              <span className="block font-display text-2xl leading-none tracking-tight">Finance OS</span>
              <span className="mt-1 block text-[0.65rem] uppercase tracking-[0.22em] text-white/45">
                Personal ledger
              </span>
            </span>
          </Link>

          <button
            type="button"
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white lg:hidden"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="subtle-scroll relative flex-1 overflow-y-auto px-3 pb-6">
          {navGroups.map((group) => (
            <div key={group.label} className="mb-6 last:mb-0">
              <p className="px-3 pb-2 text-[0.62rem] font-medium uppercase tracking-[0.22em] text-white/35">
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const isActive = item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)

                  return (
                    <Link
                      key={item.to}
                      href={item.to}
                      onClick={onClose}
                      className={cn(
                        'group flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors',
                        isActive
                          ? 'bg-white/10 text-white ring-1 ring-white/10'
                          : 'text-white/60 hover:bg-white/5 hover:text-white',
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-[1.1rem] shrink-0 transition-colors',
                          isActive ? 'text-sage' : 'text-white/40 group-hover:text-white/70',
                        )}
                        strokeWidth={1.8}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="relative border-t border-white/10 px-6 py-5">
          <div className="flex items-center gap-2 text-xs text-white/55">
            <span className="size-1.5 rounded-full bg-sage shadow-[0_0_0_4px_rgba(143,174,145,0.15)]" />
            Local workspace
          </div>
          <p className="mt-2 text-[0.7rem] leading-relaxed text-white/35">
            Local-first · ZAR · No bank connection needed
          </p>
          <form action={logoutAction}>
            <button
              type="submit"
              className="mt-3 text-[0.7rem] text-white/40 transition hover:text-white/70"
            >
              Sign out
            </button>
          </form>
        </div>
      </aside>
    </>
  )
}
