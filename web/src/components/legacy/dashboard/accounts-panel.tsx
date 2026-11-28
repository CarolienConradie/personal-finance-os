import { ArrowUpRight, Landmark } from 'lucide-react'
import Link from 'next/link'
import type { AccountSummary } from '@/lib/legacy/api'
import { formatMoney } from '@/lib/legacy/format'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'

interface AccountsPanelProps {
  accounts: AccountSummary[]
}

export function AccountsPanel({ accounts }: AccountsPanelProps) {
  const visible = accounts

  return (
    <Card className="flex h-[24rem] flex-col">
      <CardHeader
        title="Accounts"
        subtitle="Where your money lives"
        action={
          <Link
            href="/accounts"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald transition hover:text-forest"
          >
            All accounts <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <CardContent className="flex min-h-0 flex-1 flex-col pt-3">
        <div className="subtle-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <ul className="divide-y divide-line/70">
            {visible.map((account) => (
              <li key={account.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <span
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: `${account.color ?? '#1f6f4a'}1a`, color: account.color ?? '#1f6f4a' }}
                >
                  <Landmark className="size-4" strokeWidth={1.8} />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{account.name}</p>
                  <p className="mt-0.5 truncate text-[0.7rem] text-ink-muted">
                    {account.institution ?? account.type_label}
                    {account.savings_product ? ' · Savings' : ''}
                    {account.is_reserved ? ' · Reserved' : ''}
                  </p>
                </div>

                <p className="shrink-0 text-sm font-medium text-ink tnum">{formatMoney(account.balance_minor)}</p>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}
