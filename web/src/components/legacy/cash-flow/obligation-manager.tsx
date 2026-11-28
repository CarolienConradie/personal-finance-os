'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { cloneElement, useState, type ReactElement, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { Dialog } from '@/components/legacy/ui/dialog'
import { Field, Input, Select } from '@/components/legacy/ui/form'
import { Pagination } from '@/components/legacy/ui/pagination'
import { api, type Category, type Commitment, type Occurrence, type RecurringPayment } from '@/lib/legacy/api'
import { formatDate, formatMoney, parseRandInput, randInputValue } from '@/lib/legacy/format'
import { cn } from '@/lib/legacy/utils'

const KINDS = [
  { value: 'housing', label: 'Housing' },
  { value: 'debit_order', label: 'Debit order' },
  { value: 'insurance', label: 'Insurance' },
  { value: 'subscription', label: 'Subscription' },
  { value: 'medical', label: 'Medical' },
  { value: 'transport', label: 'Transport' },
  { value: 'lifestyle', label: 'Lifestyle' },
  { value: 'other', label: 'Other' },
] as const

const FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Fortnightly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annually', label: 'Annually' },
  { value: 'custom', label: 'Custom' },
] as const

const OBLIGATION_PAGE_SIZE = 6

type ObligationKind = 'recurring' | 'one_off'
type ObligationFilter = 'all' | ObligationKind

interface ObligationItem {
  key: string
  kind: ObligationKind
  id: number
  name: string
  /** Due date of the next unpaid instalment, or the commitment's due date. */
  date: string
  amount_minor: number
  recurring?: RecurringPayment
  commitment?: Commitment
  occurrences: Occurrence[]
  nextOccurrence: Occurrence | null
  lastPaidOccurrence: Occurrence | null
}

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function nextPaymentDate(day: number): string {
  const date = new Date()
  const candidate = new Date(date.getFullYear(), date.getMonth(), day)

  if (candidate < new Date(date.getFullYear(), date.getMonth(), date.getDate())) {
    candidate.setMonth(candidate.getMonth() + 1)
  }

  return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`
}

function useObligationInvalidation() {
  const queryClient = useQueryClient()

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['commitments'] }),
      queryClient.invalidateQueries({ queryKey: ['recurring-payments'] }),
      queryClient.invalidateQueries({ queryKey: ['forecast'] }),
      queryClient.invalidateQueries({ queryKey: ['reminders'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }
}

interface ObligationDialogProps {
  payment?: RecurringPayment
  trigger?: ReactNode
}

export function ObligationDialog({ payment, trigger }: ObligationDialogProps) {
  const isEditing = Boolean(payment)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'one_off' | 'recurring'>('one_off')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [transferAccountId, setTransferAccountId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [beneficiary, setBeneficiary] = useState('')
  const [frequency, setFrequency] = useState<(typeof FREQUENCIES)[number]['value']>('monthly')
  const [day, setDay] = useState('25')
  const [intervalDays, setIntervalDays] = useState('')
  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('debit_order')
  const [notes, setNotes] = useState('')
  const invalidate = useObligationInvalidation()

  const { data: accountsData } = useQuery({ queryKey: ['accounts'], queryFn: () => api.accounts() })
  const { data: categoriesData } = useQuery({ queryKey: ['categories'], queryFn: () => api.categories() })
  const { data: incomeData } = useQuery({ queryKey: ['income-sources'], queryFn: () => api.incomeSources() })

  const accounts = accountsData?.data ?? []
  const transferAccounts = accounts.filter((account) => String(account.id) !== accountId)
  const categories: Category[] = (categoriesData?.data ?? []).flatMap((root) => [root, ...(root.children ?? [])])
    .filter((category) => category.type === 'expense' || category.type === 'transfer')
  const payday = incomeData?.data[0]?.expected_day ?? 25

  const save = useMutation({
    mutationFn: async (): Promise<{ data: RecurringPayment | Commitment }> => {
      const common = {
        amount_minor: parseRandInput(amount) ?? 0,
        account_id: Number(accountId),
        category_id: categoryId ? Number(categoryId) : null,
        transfer_to_account_id: transferAccountId ? Number(transferAccountId) : null,
      }

      if (mode === 'one_off') {
        return api.createCommitment({
          description: name.trim(),
          ...common,
          due_date: dueDate,
          notes: notes.trim() || null,
        })
      }

      const payload = {
        name: name.trim(),
        beneficiary_name: beneficiary.trim() || null,
        ...common,
        frequency,
        interval_count: 1,
        interval_days: frequency === 'custom' ? Number(intervalDays) : null,
        day_of_month: frequency === 'custom' ? null : Number(day),
        start_date: dueDate,
        kind,
        notes: notes.trim() || null,
      }

      if (payment) {
        return api.updateRecurringPayment(payment.id, payload)
      }

      return api.createRecurringPayment(payload)
    },
    onSuccess: async () => {
      await invalidate()
      toast.success(
        isEditing
          ? 'Recurring obligation updated'
          : mode === 'one_off'
            ? 'One-off obligation added'
            : 'Recurring obligation added',
      )
      setOpen(false)
    },
    onError: () => toast.error('Could not save that obligation.'),
  })

  function showDialog() {
    const defaultAccount = accounts.find((account) => account.type === 'cheque') ?? accounts[0]

    setOpen(true)

    if (payment) {
      setMode('recurring')
      setName(payment.name)
      setAmount(randInputValue(payment.amount_minor))
      setAccountId(payment.account_id ? String(payment.account_id) : '')
      setCategoryId(payment.category_id ? String(payment.category_id) : '')
      setTransferAccountId(payment.transfer_to_account_id ? String(payment.transfer_to_account_id) : '')
      setDueDate(payment.start_date ?? payment.next_due_date ?? today())
      setBeneficiary(payment.beneficiary_name ?? '')
      setFrequency(payment.frequency as typeof frequency)
      setDay(String(payment.day_of_month ?? payday))
      setIntervalDays(payment.interval_days ? String(payment.interval_days) : '')
      setKind(payment.kind as typeof kind)
      setNotes(payment.notes ?? '')
      return
    }

    setMode('one_off')
    setName('')
    setAmount('')
    setAccountId(defaultAccount ? String(defaultAccount.id) : '')
    setCategoryId('')
    setTransferAccountId('')
    setDueDate(nextPaymentDate(payday))
    setBeneficiary('')
    setFrequency('monthly')
    setDay(String(payday))
    setIntervalDays('')
    setKind('debit_order')
    setNotes('')
  }

  const hasAmount = (parseRandInput(amount) ?? 0) > 0
  const recurringValid = (Boolean(beneficiary.trim()) || Boolean(transferAccountId))
    && (frequency !== 'custom' || Number(intervalDays) > 0)

  return (
    <>
      {trigger
        ? cloneElement(trigger as ReactElement<{ onClick?: () => void }>, { onClick: showDialog })
        : (
          <Button type="button" size="sm" variant="secondary" onClick={showDialog}>
            <Plus className="size-3.5" />
            Add obligation
          </Button>
        )}

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={isEditing ? 'Edit recurring obligation' : 'Add obligation'}
        description="Obligations feed cash flow, calendar, reminders and your daily balance forecast."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="obligation-form"
              disabled={save.isPending || !name.trim() || !accountId || !dueDate || !hasAmount
                || (mode === 'recurring' && !recurringValid)}
            >
              {save.isPending ? 'Saving…' : isEditing ? 'Save changes' : 'Add obligation'}
            </Button>
          </>
        }
      >
        <form
          id="obligation-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate()
          }}
        >
          {!isEditing ? (
            <Field label="Obligation type" hint="Recurring obligations create future scheduled events.">
              <Select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
                <option value="one_off">One-off</option>
                <option value="recurring">Recurring</option>
              </Select>
            </Field>
          ) : null}
          <Field label={mode === 'one_off' ? 'Description' : 'Name'}>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={mode === 'one_off' ? 'Annual insurance premium' : 'Gym membership'}
            />
          </Field>
          <Field label="Amount">
            <Input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="1500.00" inputMode="decimal" />
          </Field>
          <Field label="Pay from">
            <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Category" hint="Transfers stay out of budget totals.">
            <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">Uncategorised</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Transfer to account" hint="Optional">
            <Select value={transferAccountId} onChange={(event) => setTransferAccountId(event.target.value)}>
              <option value="">Not an account transfer</option>
              {transferAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={mode === 'one_off' ? 'Due date' : isEditing ? 'Start date' : 'First payment'}>
            <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </Field>

          {mode === 'recurring' ? (
            <>
              <Field label="Beneficiary" hint="Required unless this transfers to another account.">
                <Input value={beneficiary} onChange={(event) => setBeneficiary(event.target.value)} placeholder="Family" />
              </Field>
              <Field label="Frequency">
                <Select
                  value={frequency}
                  onChange={(event) => {
                    const value = event.target.value as typeof frequency
                    setFrequency(value)
                    if (value !== 'custom' && value !== 'weekly' && value !== 'fortnightly') {
                      setDay(String(payday))
                    }
                  }}
                >
                  {FREQUENCIES.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </Select>
              </Field>
              {frequency === 'custom' ? (
                <Field label="Repeat every (days)">
                  <Input
                    value={intervalDays}
                    onChange={(event) => setIntervalDays(event.target.value.replace(/\D/g, ''))}
                    inputMode="numeric"
                  />
                </Field>
              ) : (
                <Field label="Day of month" hint={`Payday is ${payday}.`}>
                  <Input
                    value={day}
                    onChange={(event) => {
                      const value = event.target.value.replace(/\D/g, '').slice(0, 2)
                      setDay(value)
                      if (value) {
                        setDueDate(nextPaymentDate(Number(value)))
                      }
                    }}
                    inputMode="numeric"
                  />
                </Field>
              )}
              <Field label="Kind">
                <Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
                  {KINDS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </Select>
              </Field>
            </>
          ) : null}

          <Field label="Notes" hint="Optional">
            <Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Why this payment matters" />
          </Field>
        </form>
      </Dialog>
    </>
  )
}

export function ObligationPanel() {
  const invalidate = useObligationInvalidation()
  const commitmentsQuery = useQuery({
    queryKey: ['commitments', 'all'],
    queryFn: () => api.commitments('all'),
  })
  const recurringQuery = useQuery({
    queryKey: ['recurring-payments'],
    queryFn: () => api.recurringPayments(),
  })

  const [filter, setFilter] = useState<ObligationFilter>('all')
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<string | null>(null)

  const commitments = commitmentsQuery.data?.data ?? []
  const activeCommitments = commitments.filter((item) => item.status !== 'cancelled')
  const recurring = recurringQuery.data?.data ?? []

  const obligations: ObligationItem[] = [
    ...recurring.map((item) => {
      const occurrences = [...(item.occurrences ?? [])].sort((a, b) =>
        (a.due_date ?? '').localeCompare(b.due_date ?? ''),
      )
      const next = occurrences.find((occ) => occ.status === 'scheduled') ?? null
      const lastPaid = [...occurrences].reverse().find((occ) => occ.status === 'paid') ?? null

      return {
        key: `recurring-${item.id}`,
        kind: 'recurring' as const,
        id: item.id,
        name: item.name,
        date: next?.due_date ?? item.next_due_date ?? '',
        amount_minor: next?.amount_minor ?? item.amount_minor,
        recurring: item,
        occurrences,
        nextOccurrence: next,
        lastPaidOccurrence: lastPaid,
      }
    }),
    ...activeCommitments.map((item) => ({
      key: `one-off-${item.id}`,
      kind: 'one_off' as const,
      id: item.id,
      name: item.description,
      date: item.due_date,
      amount_minor: item.amount_minor,
      commitment: item,
      occurrences: [],
      nextOccurrence: null,
      lastPaidOccurrence: null,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))

  const filteredObligations = obligations.filter((item) => filter === 'all' || item.kind === filter)
  const totalPages = Math.max(1, Math.ceil(filteredObligations.length / OBLIGATION_PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visibleObligations = filteredObligations.slice(
    (currentPage - 1) * OBLIGATION_PAGE_SIZE,
    currentPage * OBLIGATION_PAGE_SIZE,
  )

  function changeFilter(next: ObligationFilter) {
    setFilter(next)
    setPage(1)
    setExpanded(null)
  }

  const toggleRecurring = useMutation({
    mutationFn: (item: { id: number; is_active: boolean }) =>
      api.updateRecurringPayment(item.id, { is_active: !item.is_active }),
    onSuccess: async () => {
      await invalidate()
      toast.success('Recurring obligation updated')
    },
    onError: () => toast.error('Could not update that obligation.'),
  })

  const deleteRecurring = useMutation({
    mutationFn: (id: number) => api.deleteRecurringPayment(id),
    onSuccess: async () => {
      await invalidate()
      toast.success('Recurring obligation deleted')
    },
    onError: () => toast.error('Could not delete that obligation.'),
  })

  const deleteCommitment = useMutation({
    mutationFn: (id: number) => api.deleteCommitment(id),
    onSuccess: async () => {
      await invalidate()
      toast.success('One-off obligation deleted')
    },
    onError: () => toast.error('Could not delete that obligation.'),
  })

  const setOccurrenceStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'paid' | 'scheduled' }) =>
      api.updateRecurringOccurrence(id, { status }),
    onSuccess: async (_result, variables) => {
      await invalidate()
      toast.success(variables.status === 'paid' ? 'Marked paid' : 'Moved back to unpaid')
    },
    onError: () => toast.error('Could not update that occurrence.'),
  })

  const toggleCommitmentStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'paid' | 'unpaid' }) =>
      api.updateCommitment(id, { status }),
    onSuccess: async (_result, variables) => {
      await invalidate()
      toast.success(variables.status === 'paid' ? 'Marked paid' : 'Moved back to unpaid')
    },
    onError: () => toast.error('Could not update that commitment.'),
  })

  const busy =
    setOccurrenceStatus.isPending
    || toggleCommitmentStatus.isPending
    || toggleRecurring.isPending
    || deleteRecurring.isPending
    || deleteCommitment.isPending

  if (commitmentsQuery.isLoading || recurringQuery.isLoading) {
    return null
  }

  const unpaidCount = obligations.filter((item) => !isSettled(item)).length

  return (
    <Card>
      <CardHeader
        title="Obligations"
        subtitle="Tick one off the moment it goes out"
        action={<ObligationDialog />}
      />
      <CardContent className="pt-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { value: 'all', label: 'All' },
              { value: 'recurring', label: 'Recurring' },
              { value: 'one_off', label: 'One-off' },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => changeFilter(option.value)}
                className={cn(
                  'rounded-full border px-3 py-1 text-[0.72rem] font-medium transition',
                  filter === option.value
                    ? 'border-ink bg-ink text-canvas'
                    : 'border-line text-ink-muted hover:border-ink/40 hover:text-ink',
                )}
              >
                {option.label}
                <span className="ml-1.5 opacity-60">
                  {option.value === 'all'
                    ? obligations.length
                    : obligations.filter((item) => item.kind === option.value).length}
                </span>
              </button>
            ))}
          </div>
          {unpaidCount > 0 ? (
            <p className="text-[0.72rem] text-ink-muted">{unpaidCount} still to pay</p>
          ) : obligations.length > 0 ? (
            <p className="text-[0.72rem] text-emerald">All caught up</p>
          ) : null}
        </div>

        {filteredObligations.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">No obligations yet.</p>
        ) : (
          <ul className="divide-y divide-line/50">
            {visibleObligations.map((item) => (
              <ObligationRow
                key={item.key}
                item={item}
                busy={busy}
                isExpanded={expanded === item.key}
                onToggleExpanded={() => setExpanded((current) => (current === item.key ? null : item.key))}
                onTogglePaid={() => {
                  if (item.commitment) {
                    toggleCommitmentStatus.mutate({
                      id: item.commitment.id,
                      status: item.commitment.status === 'paid' ? 'unpaid' : 'paid',
                    })
                    return
                  }
                  if (item.nextOccurrence) {
                    setOccurrenceStatus.mutate({ id: item.nextOccurrence.id, status: 'paid' })
                    return
                  }
                  if (item.lastPaidOccurrence) {
                    setOccurrenceStatus.mutate({ id: item.lastPaidOccurrence.id, status: 'scheduled' })
                  }
                }}
                onOccurrenceStatus={(id, status) => setOccurrenceStatus.mutate({ id, status })}
                onTogglePause={() =>
                  item.recurring
                  && toggleRecurring.mutate({ id: item.id, is_active: item.recurring.is_active })
                }
                onDelete={() =>
                  item.recurring ? deleteRecurring.mutate(item.id) : deleteCommitment.mutate(item.id)
                }
              />
            ))}
          </ul>
        )}

        <Pagination
          page={currentPage}
          totalPages={totalPages}
          total={filteredObligations.length}
          label="obligations"
          onChange={(next) => {
            setPage(next)
            setExpanded(null)
          }}
        />
      </CardContent>
    </Card>
  )
}

function isSettled(item: ObligationItem): boolean {
  if (item.commitment) return item.commitment.status === 'paid'
  // Nothing left to pay only counts once instalments exist: a schedule that has not
  // been materialised yet has no next occurrence either, and is not paid off.
  return item.occurrences.length > 0 && item.nextOccurrence === null
}

/** Is there an instalment or commitment the tick button can act on? */
function canTogglePaid(item: ObligationItem): boolean {
  if (item.commitment) return item.commitment.status !== 'cancelled'
  return item.nextOccurrence !== null || item.lastPaidOccurrence !== null
}

interface ObligationRowProps {
  item: ObligationItem
  busy: boolean
  isExpanded: boolean
  onToggleExpanded: () => void
  onTogglePaid: () => void
  onOccurrenceStatus: (id: number, status: 'paid' | 'scheduled') => void
  onTogglePause: () => void
  onDelete: () => void
}

function ObligationRow({
  item,
  busy,
  isExpanded,
  onToggleExpanded,
  onTogglePaid,
  onOccurrenceStatus,
  onTogglePause,
  onDelete,
}: ObligationRowProps) {
  const settled = isSettled(item)
  const canToggle = canTogglePaid(item)
  const paused = item.recurring ? !item.recurring.is_active : false
  const scheduled = item.occurrences.filter((occ) => occ.status === 'scheduled')
  const overdue = !settled && !paused && item.date !== '' && item.date < today()

  const meta = [
    item.date ? formatDate(item.date, 'd MMM') : 'No date',
    item.recurring?.frequency_label ?? 'One-off',
    paused ? 'Paused' : null,
  ].filter(Boolean) as string[]

  return (
    <li className="py-1.5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onTogglePaid}
          disabled={busy || !canToggle}
          aria-label={settled ? `Move ${item.name} back to unpaid` : `Mark ${item.name} paid`}
          title={
            canToggle
              ? settled
                ? 'Move back to unpaid'
                : 'Mark paid'
              : 'No instalment scheduled yet'
          }
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full border transition',
            'disabled:cursor-not-allowed disabled:opacity-40',
            settled
              ? 'border-emerald bg-emerald text-white hover:bg-emerald/85'
              : 'border-line text-transparent hover:border-emerald hover:text-emerald/40',
          )}
        >
          <Check className="size-4" strokeWidth={2.6} />
        </button>

        <div className="min-w-0 flex-1">
          <p className={cn('truncate text-sm font-medium', settled ? 'text-ink-muted' : 'text-ink')}>
            {item.name}
          </p>
          <p className="truncate text-[0.7rem] text-ink-muted/80">
            {meta.join(' · ')}
            {overdue ? <span className="ml-1.5 font-medium text-terracotta">Overdue</span> : null}
            {settled ? <span className="ml-1.5 font-medium text-emerald">Paid</span> : null}
          </p>
        </div>

        <p
          className={cn(
            'shrink-0 text-sm tnum',
            settled ? 'text-ink-muted/70' : 'text-ink',
          )}
        >
          {formatMoney(item.amount_minor)}
        </p>

        <button
          type="button"
          onClick={onToggleExpanded}
          aria-label={`${isExpanded ? 'Hide' : 'Show'} options for ${item.name}`}
          aria-expanded={isExpanded}
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full text-ink-muted/60 transition',
            'hover:bg-forest/5 hover:text-ink',
            isExpanded && 'bg-forest/5 text-ink',
          )}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </div>

      {isExpanded ? (
        <div className="mt-2 space-y-2 rounded-xl bg-surface-muted/60 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.recurring ? (
              <>
                <ObligationDialog
                  payment={item.recurring}
                  trigger={(
                    <Button type="button" size="sm" variant="secondary" className="h-7 px-3 text-[0.7rem]">
                      <Pencil className="size-3" /> Edit
                    </Button>
                  )}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 px-3 text-[0.7rem]"
                  onClick={onTogglePause}
                  disabled={busy}
                >
                  {item.recurring.is_active ? (
                    <>
                      <Pause className="size-3" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="size-3" /> Resume
                    </>
                  )}
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-3 text-[0.7rem] text-terracotta hover:bg-terracotta/10 hover:text-terracotta"
              onClick={onDelete}
              disabled={busy}
            >
              <Trash2 className="size-3" /> Delete
            </Button>
          </div>

          {scheduled.length > 1 ? (
            <div>
              <p className="mb-1 text-[0.62rem] uppercase tracking-[0.12em] text-ink-muted/60">
                Also scheduled
              </p>
              <ul className="space-y-0.5">
                {scheduled.slice(1, 4).map((occ) => (
                  <li key={occ.id} className="flex items-center justify-between gap-2 text-[0.72rem]">
                    <span className="text-ink-muted">
                      {occ.due_date ? formatDate(occ.due_date, 'd MMM yyyy') : '—'} ·{' '}
                      {formatMoney(occ.amount_minor ?? 0)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOccurrenceStatus(occ.id, 'paid')}
                      disabled={busy}
                      className="rounded-full px-2 py-0.5 text-[0.68rem] text-ink-muted transition hover:bg-emerald/10 hover:text-emerald disabled:opacity-40"
                    >
                      Mark paid
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
