import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/actions/auth";
import type { CurrentUser } from "@/lib/auth";

const navigation = [
  { group: "Overview", items: [{ href: "/", label: "Dashboard" }] },
  {
    group: "Track",
    items: [
      { href: "/cash-flow", label: "Cash flow" },
      { href: "/transactions", label: "Transactions" },
      { href: "/imports", label: "Imports" },
    ],
  },
  {
    group: "Plan",
    items: [
      { href: "/budget", label: "Budget" },
      { href: "/accounts", label: "Accounts" },
      { href: "/credit-cards", label: "Credit cards" },
      { href: "/income", label: "Income" },
      { href: "/savings", label: "Savings" },
      { href: "/goals", label: "Goals" },
    ],
  },
  {
    group: "Review",
    items: [
      { href: "/reports", label: "Reports" },
      { href: "/credit-health", label: "Credit health" },
      { href: "/calendar", label: "Calendar" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

export function AppShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <details className="lg:hidden">
              <summary className="cursor-pointer rounded-xl border border-line bg-surface px-3 py-2 text-sm">
                Menu
              </summary>
              <div className="absolute left-4 top-16 z-40 w-64 rounded-panel border border-line bg-surface p-4 shadow-panel">
                <NavGroups />
              </div>
            </details>
            <Link href="/" className="font-display text-lg font-semibold">
              Personal Finance OS
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-ink-muted sm:block">{user.email}</span>
            <form action={logoutAction}>
              <button
                type="submit"
                className="rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium hover:border-emerald"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-8 px-4 py-8 sm:px-6">
        <aside className="hidden w-56 shrink-0 lg:block">
          <nav className="sticky top-24 rounded-panel border border-line bg-surface p-4 shadow-panel">
            <NavGroups />
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

function NavGroups() {
  return (
    <div className="space-y-5">
      {navigation.map((section) => (
        <div key={section.group}>
          <p className="px-3 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-ink-muted">
            {section.group}
          </p>
          <div className="mt-2 space-y-1">
            {section.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="block rounded-lg px-3 py-2 text-sm text-ink-muted transition hover:bg-surface-muted hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
