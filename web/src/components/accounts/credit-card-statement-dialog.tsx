'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/form'
import { api, type Account } from '@/lib/finance/api'
import { formatMoney, parseRandInput, randInputValue } from '@/lib/finance/format'

interface CreditCardStatementDialogProps {
  account: Account
}

export function CreditCardStatementDialog({ account }: CreditCardStatementDialogProps) {
  const [open, setOpen] = useState(false)
  const [creditLimit, setCreditLimit] = useState('')
  const [statementBalance, setStatementBalance] = useState('')
  const [minimumPayment, setMinimumPayment] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [paymentDueDay, setPaymentDueDay] = useState('')
  const [nextStatementDate, setNextStatementDate] = useState('')
  const [nextPaymentDueDate, setNextPaymentDueDate] = useState('')
  const [paymentStrategy, setPaymentStrategy] = useState<'minimum' | 'statement' | 'full_balance'>('minimum')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const queryClient = useQueryClient()

  const detail = account.credit_card_detail
  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.accounts(),
  })
  const paymentAccounts = accountsData?.data.filter((item) => item.type !== 'credit_card') ?? []
  const unreadableAmount = [creditLimit, statementBalance, minimumPayment].some(
    (value) => value.trim() !== '' && parseRandInput(value) === null,
  )

  // A date that has passed is shown moved on to the next month. Saving it with last month's
  // amounts would pass them off as a new statement, so dates are only sent with a change to it.
  const isNewStatement = detail == null
    || parseRandInput(statementBalance) !== detail.statement_balance_minor
    || parseRandInput(minimumPayment) !== detail.minimum_payment_minor
    || statementDay !== dayInput(detail.statement_day)
    || paymentDueDay !== dayInput(detail.payment_due_day)
    || nextStatementDate !== (detail.next_statement_date ?? '')
    || nextPaymentDueDate !== (detail.next_payment_due_date ?? '')

  const save = useMutation({
    mutationFn: () =>
      api.updateAccount(account.id, {
        credit_limit_minor: parseRandInput(creditLimit) ?? detail?.credit_limit_minor ?? null,
        statement_balance_minor: parseRandInput(statementBalance) ?? null,
        minimum_payment_minor: parseRandInput(minimumPayment) ?? null,
        ...(isNewStatement ? {
          statement_day: statementDay ? Number(statementDay) : null,
          payment_due_day: paymentDueDay ? Number(paymentDueDay) : null,
          next_statement_date: nextStatementDate || null,
          next_payment_due_date: nextPaymentDueDate || null,
        } : {}),
        payment_strategy: paymentStrategy,
        payment_account_id: paymentAccountId ? Number(paymentAccountId) : null,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['credit-cards'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['reminders'] }),
      ])
      toast.success('Card statement updated')
      setOpen(false)
    },
    onError: () => toast.error('Could not update that card statement.'),
  })

  function showEditor() {
    setCreditLimit(detail ? randInputValue(detail.credit_limit_minor) : '')
    setStatementBalance(detail ? randInputValue(detail.statement_balance_minor) : '')
    setMinimumPayment(detail ? randInputValue(detail.minimum_payment_minor) : '')
    setStatementDay(dayInput(detail?.statement_day))
    setPaymentDueDay(dayInput(detail?.payment_due_day))
    setNextStatementDate(detail?.next_statement_date ?? '')
    setNextPaymentDueDate(detail?.next_payment_due_date ?? '')
    setPaymentStrategy(detail?.payment_strategy ?? 'minimum')
    setPaymentAccountId(detail?.payment_account_id ? String(detail.payment_account_id) : '')
    setOpen(true)
  }

  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={showEditor}>
        <Pencil className="size-3.5" />
        Update statement
      </Button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Update ${account.name}`}
        description="Capture the latest statement and choose how the due-date payment is forecast. Full payoff is recalculated from the card balance each month."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" form="credit-card-statement-form" disabled={save.isPending || unreadableAmount}>
              {save.isPending ? 'Saving…' : 'Save statement'}
            </Button>
          </>
        }
      >
        <form
          id="credit-card-statement-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (unreadableAmount) return
            save.mutate()
          }}
        >
          <Field label="Credit limit" hint={amountHint(creditLimit, 'Total approved limit on the card.')}>
            <Input
              value={creditLimit}
              onChange={(event) => setCreditLimit(event.target.value)}
              placeholder="53000.00"
              inputMode="decimal"
            />
          </Field>
          <Field label="Statement balance" hint={amountHint(statementBalance)}>
            <Input
              value={statementBalance}
              onChange={(event) => setStatementBalance(event.target.value)}
              placeholder="0.00"
              inputMode="decimal"
            />
          </Field>
          <Field label="Minimum payment" hint={amountHint(minimumPayment)}>
            <Input
              value={minimumPayment}
              onChange={(event) => setMinimumPayment(event.target.value)}
              placeholder="0.00"
              inputMode="decimal"
            />
          </Field>
          <Field label="Statement day">
            <Input
              value={statementDay}
              onChange={(event) => setStatementDay(event.target.value.replace(/\D/g, '').slice(0, 2))}
              placeholder="2"
              inputMode="numeric"
            />
          </Field>
          <Field label="Payment due day">
            <Input
              value={paymentDueDay}
              onChange={(event) => setPaymentDueDay(event.target.value.replace(/\D/g, '').slice(0, 2))}
              placeholder="25"
              inputMode="numeric"
            />
          </Field>
          <Field label="Next statement date" hint="Optional override">
            <Input type="date" value={nextStatementDate} onChange={(event) => setNextStatementDate(event.target.value)} />
          </Field>
          <Field label="Next payment due date" hint="Optional override">
            <Input
              type="date"
              value={nextPaymentDueDate}
              onChange={(event) => setNextPaymentDueDate(event.target.value)}
            />
          </Field>
          <Field
            label="Payment plan"
            hint="Full payoff learns the current card balance instead of repeating a fixed amount."
          >
            <Select value={paymentStrategy} onChange={(event) => setPaymentStrategy(event.target.value as typeof paymentStrategy)}>
              <option value="minimum">Minimum payment</option>
              <option value="statement">Full statement balance</option>
              <option value="full_balance">Pay off entire card</option>
            </Select>
          </Field>
          <Field label="Pay from" hint="Leave on auto to use your main account.">
            <Select value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)}>
              <option value="">Auto (main account)</option>
              {paymentAccounts.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </Select>
          </Field>
        </form>
      </Dialog>
    </>
  )
}

function dayInput(day: number | undefined): string {
  return day ? String(day) : ''
}

// Echoes back how an amount will be saved, so "50 000,00" and "50,000.00" both
// visibly read as R50 000 and a typo is caught before it reaches the card.
function amountHint(value: string, fallback?: string): ReactNode {
  if (value.trim() === '') return fallback ?? null

  const minor = parseRandInput(value)
  if (minor === null) {
    return <span className="text-terracotta">Can&apos;t read this amount. Use digits, like <span className="whitespace-nowrap">50 000,00</span>.</span>
  }

  return `Saves as ${formatMoney(minor, { decimals: 2 })}`
}
