'use client'

import { useState, useSyncExternalStore } from 'react'
import { format } from 'date-fns'
import { Menu, RefreshCw } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { cn } from '@/lib/legacy/utils'
import { Badge } from '@/components/legacy/ui/badge'
import { navGroups } from './nav'

const subscribe = () => () => {}
const getToday = () => format(new Date(), 'EEE d MMMM')
const getServerToday = () => null

interface TopbarProps {
  onOpenNav: () => void
  demoMode: boolean
}

export function Topbar({ onOpenNav, demoMode }: TopbarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const today = useSyncExternalStore(subscribe, getToday, getServerToday)

  const navItem = navGroups
    .flatMap((group) => group.items)
    .find((item) => (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)))

  const title = pathname === '/' ? 'Overview' : (navItem?.label ?? 'Finance OS')
  const description = navItem?.description ?? 'Your personal finance workspace'

  function refresh() {
    setRefreshing(true)

    try {
      router.refresh()
      toast.success('Dashboard refreshed')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/85 backdrop-blur-xl">
      <div className="flex min-h-[5.5rem] items-center gap-4 px-4 sm:px-6 lg:px-10">
        <button
          type="button"
          onClick={onOpenNav}
          className="rounded-full border border-line bg-surface p-2.5 text-ink-muted transition hover:text-ink lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="size-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[2rem] leading-none text-ink sm:text-[2.3rem]">{title}</h1>
          <p className="mt-1.5 hidden truncate text-sm text-ink-muted sm:block">{description}</p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden text-right md:block">
            <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Today</p>
            <p className="text-sm font-medium text-ink">{today}</p>
          </div>

          {demoMode ? (
            <Badge tone="ochre" className="hidden sm:inline-flex">
              <span className="size-1.5 rounded-full bg-ochre" />
              Demo
            </Badge>
          ) : null}

          <button
            type="button"
            onClick={refresh}
            className="inline-flex size-10 items-center justify-center rounded-full border border-line bg-surface text-ink-muted transition hover:border-emerald/40 hover:text-ink"
            aria-label="Refresh data"
          >
            <RefreshCw className={cn('size-4', refreshing && 'animate-spin')} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </header>
  )
}
