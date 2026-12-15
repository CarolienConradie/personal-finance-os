'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, Landmark, LineChart, Pencil, PiggyBank, Trash2, Wallet, type LucideIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Input, Select } from '@/components/ui/form'
import { Progress } from '@/components/ui/progress'
import { RowsSkeleton } from '@/components/ui/skeleton'
import { AddAccountDialog } from '@/components/accounts/add-account-dialog'
import { api, type Account } from '@/lib/finance/api'
import { formatMoney, parseRandInput, randInputValue } from '@/lib/finance/format'
import { cn } from '@/lib/finance/utils'

const icons: Record<string, LucideIcon> = {
  cheque: Wallet,
  savings: PiggyBank,
  investment: LineChart,
  credit_card: CreditCard,
  loan: Landmark,
  cash: Wallet,
}

const assetTypes = new Set(['cheque', 'savings', 'investment', 'cash'])
const liabilityTypes = new Set(['credit_card', 'loan'])

const savingsProductTypes = [
  'other',
  'tfsa',
  'notice',
  'emergency',
  'home_deposit',
  'retirement_annuity',
]

export function AccountsPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['accounts'],
    queryFn: api.accounts,
  })

  const accounts = data?.data ?? []
  // The totals count only the accounts marked "include in net worth", the same as the
  // dashboard. They used to add up every account, so unticking one changed nothing.
  const counted = accounts.filter((account) => account.include_in_net_worth)
  const leftOut = accounts.length - counted.length
  // Only what is actually owed counts as a liability. A card paid beyond its balance
  // sits in credit, so it adds to assets instead of inflating what you owe.
  const liabilityAccounts = counted.filter((account) => liabilityTypes.has(account.type))
  const liabilities = liabilityAccounts.reduce(
    (total, account) => total + Math.max(0, -account.balance_minor),
    0,
  )
  const liabilityCredit = liabilityAccounts.reduce(
    (total, account) => total + Math.max(0, account.balance_minor),
    0,
  )
  const assets = counted
    .filter((account) => assetTypes.has(account.type))
    .reduce((total, account) => total + account.balance_minor, 0) + liabilityCredit

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <AddAccountDialog />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Total assets</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{formatMoney(assets)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Total liabilities</p>
          <p className="mt-3 font-display text-3xl leading-none text-terracotta tnum">{formatMoney(liabilities)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Net worth</p>
          <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">{formatMoney(assets - liabilities)}</p>
          {leftOut > 0 ? (
            <p className="mt-2 text-xs text-ink-muted">
              Leaves out {leftOut} {leftOut === 1 ? 'account' : 'accounts'} you chose not to count
            </p>
          ) : null}
        </Card>
      </div>

      {isError ? (
        <Card>
          <EmptyState title="Could not load accounts" description="Check that the API is running." />
        </Card>
      ) : isLoading ? (
        <Card>
          <CardHeader title="Your accounts" subtitle="Loading balances and bank links" />
          <CardContent className="pt-2">
            <RowsSkeleton count={6} />
          </CardContent>
        </Card>
      ) : accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Landmark className="size-5" />}
            title="No accounts yet"
            description="Add your first bank, card or savings account to start tracking balances."
          />
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Your accounts"
            subtitle="Balances, bank links and card details in one place"
            action={<Badge tone="neutral">{accounts.length} accounts</Badge>}
          />
          <CardContent className="pt-1">
            <ul className="space-y-3">
              {accounts.map((account) => (
                <AccountRow key={account.id} account={account} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function AccountRow({ account }: { account: Account }) {
  const Icon = icons[account.type] ?? Wallet
  const isLiability = liabilityTypes.has(account.type)
  // A positive balance on a card or loan means it is in credit, not that more is owed.
  const inCredit = isLiability && account.balance_minor > 0
  const owed = isLiability ? Math.max(0, -account.balance_minor) : 0
  const balance = isLiability ? (inCredit ? account.balance_minor : owed) : account.balance_minor
  const detail = account.credit_card_detail
  const util = detail && detail.credit_limit_minor > 0 ? (owed / detail.credit_limit_minor) * 100 : 0
  const color = account.color ?? '#1f6f4a'
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  return (
    <li className="relative overflow-hidden rounded-2xl border border-line/70 bg-surface px-4 py-4 sm:px-5">
      <div className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: color }} />

      <div className="grid gap-4 pl-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `${color}18`, color }}
          >
            <Icon className="size-5" strokeWidth={1.8} />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-ink">{account.name}</p>
              <Badge tone={isLiability && !inCredit ? 'terracotta' : 'emerald'}>{account.type_label}</Badge>
              {inCredit ? <Badge tone="emerald">In credit</Badge> : null}
              {account.is_reserved ? <Badge tone="ochre">Reserved</Badge> : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-ink-muted">
              {account.institution ?? 'No bank linked'}
              {account.account_number_last4 ? ` ···· ${account.account_number_last4}` : ''}
            </p>

            {detail ? (
              <div className="mt-3 max-w-sm">
                <div className="mb-1.5 flex justify-between gap-3 text-[0.68rem] text-ink-muted">
                  <span>{util.toFixed(1)}% of limit used</span>
                  <span>{formatMoney(detail.available_credit_minor)} available</span>
                </div>
                <Progress value={util} tone={util > 75 ? 'terracotta' : util > 40 ? 'ochre' : 'emerald'} />
                <p className="mt-2 text-[0.68rem] text-ink-muted/70">
                  Payment due {detail.next_payment_due_date ?? 'not scheduled'}
                </p>
              </div>
            ) : account.savings_detail ? (
              <p className="mt-2 text-xs text-ink-muted">
                {account.savings_detail.product_type_label} ·{' '}
                {(account.savings_detail.interest_rate_bps / 100).toFixed(2)}% p.a.
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-line/60 pt-3 lg:border-t-0 lg:pt-0">
          <div className="lg:text-right">
            <p
              className={cn(
                'font-display text-[1.9rem] leading-none tnum',
                inCredit ? 'text-emerald' : 'text-ink',
              )}
            >
              {inCredit ? '+' : ''}
              {formatMoney(balance, inCredit ? { decimals: 2 } : {})}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {!isLiability ? 'Current balance' : inCredit ? 'Paid ahead — nothing owed' : 'Outstanding balance'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="rounded-full p-1.5 text-ink-muted transition hover:bg-surface-muted hover:text-emerald"
              onClick={() => setEditOpen(true)}
              aria-label={`Edit ${account.name}`}
            >
              <Pencil className="size-4" />
            </button>
            <button
              type="button"
              className="rounded-full p-1.5 text-ink-muted transition hover:bg-terracotta/10 hover:text-terracotta"
              onClick={() => setDeleteOpen(true)}
              aria-label={`Remove ${account.name}`}
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {editOpen ? <AccountEditDialog account={account} open onOpenChange={setEditOpen} /> : null}
      <AccountDeleteDialog account={account} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </li>
  )
}


function AccountEditDialog({
  account,
  open,
  onOpenChange,
}: {
  account: Account
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(account.name)
  const [institution, setInstitution] = useState(account.institution ?? '')
  const [last4, setLast4] = useState(account.account_number_last4 ?? '')
  const [color, setColor] = useState(account.color ?? '#1f6f4a')
  const [reserved, setReserved] = useState(account.is_reserved)
  const [includeInNetWorth, setIncludeInNetWorth] = useState(account.include_in_net_worth)
  const [active, setActive] = useState(account.is_active)
  const [productType, setProductType] = useState(account.savings_detail?.product_type ?? 'other')
  const [rate, setRate] = useState(String((account.savings_detail?.interest_rate_bps ?? 0) / 100))
  // Cards and loans are edited as the amount owed, the number the bank shows,
  // and stored as a negative balance. A minus means the account is in credit.
  const isLiability = liabilityTypes.has(account.type)
  const [balanceInput, setBalanceInput] = useState(
    randInputValue(isLiability ? -account.balance_minor : account.balance_minor),
  )
  const typedMinor = parseRandInput(balanceInput)
  const balanceMinor = typedMinor === null ? null : isLiability ? -typedMinor : typedMinor
  const unreadableBalance = balanceInput.trim() !== '' && typedMinor === null
  const isSavings = account.type === 'savings' || account.type === 'investment'
  const save = useMutation({
    mutationFn: () => {
      const percentage = Number(rate.replace(',', '.'))
      const payload: Parameters<typeof api.updateAccount>[1] = {
        name: name.trim(),
        institution: institution.trim() || null,
        account_number_last4: last4.trim() || null,
        color: color || null,
        is_reserved: reserved,
        include_in_net_worth: includeInNetWorth,
        is_active: active,
      }
      if (balanceMinor !== null && balanceMinor !== account.balance_minor) {
        payload.set_balance_minor = balanceMinor
      }
      if (isSavings) {
        payload.savings_product_type = productType
        payload.savings_interest_rate_bps = Number.isFinite(percentage) ? Math.round(percentage * 100) : null
      }
      return api.updateAccount(account.id, payload)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['credit-cards'] }),
        queryClient.invalidateQueries({ queryKey: ['savings'] }),
      ])
      toast.success(`${name.trim()} updated`)
      onOpenChange(false)
    },
    onError: () => toast.error('Could not save those changes.'),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Edit ${account.name}`}
      description="Change the name, bank details and how this account is used in your totals."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`edit-account-${account.id}`} disabled={save.isPending || !name.trim() || unreadableBalance}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form
        id={`edit-account-${account.id}`}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (unreadableBalance) return
          save.mutate()
        }}
      >
        <Field label="Account name" className="sm:col-span-2">
          <Input value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>

        <Field label="Bank or provider">
          <Input value={institution} onChange={(event) => setInstitution(event.target.value)} placeholder="FNB" />
        </Field>

        <Field label="Last 4 digits">
          <Input
            value={last4}
            onChange={(event) => setLast4(event.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            placeholder="4821"
          />
        </Field>

        <Field label="Card / account colour">
          <div className="flex h-11 items-center gap-3 rounded-xl border border-line bg-surface px-3">
            <input
              type="color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
              className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
              aria-label="Account colour"
            />
            <span className="text-sm text-ink-muted">{color}</span>
          </div>
        </Field>

        <Field
          label={isLiability ? 'Amount owed (ZAR)' : 'Current balance (ZAR)'}
          className="sm:col-span-2"
          hint={balanceHint(balanceInput, balanceMinor, isLiability)}
        >
          <Input
            value={balanceInput}
            onChange={(event) => setBalanceInput(event.target.value)}
            inputMode="decimal"
            placeholder="0.00"
          />
        </Field>

        {isSavings ? (
          <>
            <Field label="Savings type">
              <Select value={productType} onChange={(event) => setProductType(event.target.value)}>
                {savingsProductTypes.map((type) => (
                  <option key={type} value={type}>
                    {type.replaceAll('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Interest rate (% p.a.)">
              <Input
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                inputMode="decimal"
                placeholder="5.25"
              />
            </Field>
          </>
        ) : null}

        <Field label="Account options" className="sm:col-span-2">
          <div className="flex flex-wrap gap-4 rounded-xl border border-line bg-surface-muted/50 px-3 py-3 text-sm text-ink-muted">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="size-4 accent-forest" />
              Active
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={includeInNetWorth} onChange={(event) => setIncludeInNetWorth(event.target.checked)} className="size-4 accent-forest" />
              Include in net worth
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={reserved} onChange={(event) => setReserved(event.target.checked)} className="size-4 accent-forest" />
              Reserve
            </label>
          </div>
        </Field>
      </form>
    </Dialog>
  )
}

function AccountDeleteDialog({
  account,
  open,
  onOpenChange,
}: {
  account: Account
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api.deleteAccount(account.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['credit-cards'] }),
        queryClient.invalidateQueries({ queryKey: ['savings'] }),
      ])
      toast.success(`${account.name} removed`)
      onOpenChange(false)
    },
    onError: () => toast.error('Could not remove that account.'),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Remove this account?"
      description="The account is hidden from your dashboard and reports. Transactions you already imported are kept."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {remove.isPending ? 'Removing…' : 'Remove account'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink">“{account.name}” will be removed.</p>
    </Dialog>
  )
}

function balanceHint(input: string, balanceMinor: number | null, isLiability: boolean): ReactNode {
  if (input.trim() === '') {
    return isLiability
      ? 'Type the amount your bank shows as owed. Put a minus in front if the card is in credit.'
      : 'Sets the balance to exactly this amount.'
  }

  if (balanceMinor === null) {
    return <span className="text-terracotta">Can&apos;t read this amount. Use digits, like <span className="whitespace-nowrap">7 100,00</span>.</span>
  }

  if (!isLiability) return `Balance will be exactly ${formatMoney(balanceMinor, { decimals: 2 })}`
  if (balanceMinor > 0) return `Saves as ${formatMoney(balanceMinor, { decimals: 2 })} in credit`
  return `Saves as exactly ${formatMoney(-balanceMinor, { decimals: 2 })} owed`
}
