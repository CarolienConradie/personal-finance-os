'use client'

import { useState, type ReactNode } from 'react'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'

interface AppShellProps {
  children: ReactNode
  demoMode: boolean
}

export function AppShell({ children, demoMode }: AppShellProps) {
  const [navOpen, setNavOpen] = useState(false)

  return (
    <div className="min-h-svh">
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />

      <div className="lg:pl-72">
        <Topbar onOpenNav={() => setNavOpen(true)} demoMode={demoMode} />

        <main className="mx-auto w-full max-w-[1500px] px-4 pb-16 pt-6 sm:px-6 lg:px-10 lg:pt-8">
          {children}
        </main>
      </div>
    </div>
  )
}
