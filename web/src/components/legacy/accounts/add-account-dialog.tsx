'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Dialog } from '@/components/legacy/ui/dialog'
import { Field, Input, Select } from '@/components/legacy/ui/form'
import { api } from '@/lib/legacy/api'
import { parseRandInput } from '@/lib/legacy/format'

const accountTypes = [
  { value: 'cheque', label: 'Cheque / current account' },
  { value: 'savings', label: 'Savings account' },
  { value: 'credit_card', label: 'Credit card' },
  { value: 'investment', label: 'Investment' },
  { value: 'loan', label: 'Loan' },
  { value: 'cash', label: 'Cash wallet' },
]

const savingsProductTypes = [
  { value: 'other', label: 'Other savings' },
  { value: 'tfsa', label: 'Tax-free savings (TFSA)' },
  { value: 'notice', label: 'Notice savings' },
  { value: 'emergency', label: 'Emergency fund' },
  { value: 'home_deposit', label: 'Home deposit' },
  { value: 'retirement_annuity', label: 'Retirement annuity' },
]

const bankSuggestions = ['FNB', 'Capitec', 'ABSA', 'Standard Bank', 'Nedbank', 'Discovery Bank', 'Investec', 'TymeBank', 'African Bank']

export function AddAccountDialog() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState('cheque')
  const [institution, setInstitution] = useState('')
  const [last4, setLast4] = useState('')
  const [openingBalance, setOpeningBalance] = useState('0')
  const [openingDate, setOpeningDate] = useState('')
  const [creditLimit, setCreditLimit] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [paymentDueDay, setPaymentDueDay] = useState('')
  const [savingsProductType, setSavingsProductType] = useState('other')
  const [color, setColor] = useState('#1f6f4a')
  const queryClient = useQueryClient()

  const isLiability = type === 'credit_card' || type === 'loan'
  const isSavingsLike = type === 'savings' || type === 'investment'

  const create = useMutation({
    mutationFn: () =>
      api.createAccount({
        name: name.trim(),
        type,
        institution: institution.trim() || null,
        account_number_last4: last4.trim() || null,
        opening_balance_minor: parseRandInput(openingBalance) ?? 0,
        opening_date: openingDate || null,
        color,
        credit_limit_minor: type === 'credit_card' ? (parseRandInput(creditLimit) ?? 0) : null,
        statement_day: type === 'credit_card' && statementDay ? Number(statementDay) : null,
        payment_due_day: type === 'credit_card' && paymentDueDay ? Number(paymentDueDay) : null,
        savings_product_type: isSavingsLike ? savingsProductType : null,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['credit-cards'] }),
        queryClient.invalidateQueries({ queryKey: ['savings'] }),
      ])
      toast.success(`${name.trim()} added`)
      setOpen(false)
      reset()
    },
    onError: () => toast.error('Could not add the account. Check the fields and try again.'),
  })

  function reset() {
    setName('')
    setType('cheque')
    setInstitution('')
    setLast4('')
    setOpeningBalance('0')
    setOpeningDate('')
    setCreditLimit('')
    setStatementDay('')
    setPaymentDueDay('')
    setSavingsProductType('other')
    setColor('#1f6f4a')
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) reset()
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Add account
      </Button>

      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        title="Add an account"
        description="Start with the balance that appears in your banking app today. You can add transactions after this."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" form="add-account-form" disabled={create.isPending || !name.trim()}>
              {create.isPending ? 'Adding…' : 'Add account'}
            </Button>
          </>
        }
      >
        <form
          id="add-account-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            create.mutate()
          }}
        >
          <Field label="Account name" className="sm:col-span-2">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Everyday cheque" required />
          </Field>

          <Field label="Account type">
            <Select value={type} onChange={(event) => setType(event.target.value)}>
              {accountTypes.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          {isSavingsLike ? (
            <Field label="Savings type">
              <Select value={savingsProductType} onChange={(event) => setSavingsProductType(event.target.value)}>
                {savingsProductTypes.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <Field label="Bank or provider">
            <Input
              list="account-banks"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
              placeholder="FNB"
            />
            <datalist id="account-banks">
              {bankSuggestions.map((bank) => (
                <option key={bank} value={bank} />
              ))}
            </datalist>
          </Field>

          <Field label="Last 4 digits">
            <Input
              value={last4}
              onChange={(event) => setLast4(event.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4821"
              inputMode="numeric"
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
            label={isLiability ? 'Amount owed now' : 'Opening balance'}
            hint={isLiability ? 'Enter the amount you owe as a positive number.' : 'The balance in the account today.'}
          >
            <Input
              value={openingBalance}
              onChange={(event) => setOpeningBalance(event.target.value)}
              placeholder="0.00"
              inputMode="decimal"
            />
          </Field>

          <Field label="Opening date (optional)">
            <Input type="date" value={openingDate} onChange={(event) => setOpeningDate(event.target.value)} />
          </Field>

          {type === 'credit_card' ? (
            <>
              <Field label="Credit limit" className="sm:col-span-2">
                <Input
                  value={creditLimit}
                  onChange={(event) => setCreditLimit(event.target.value)}
                  placeholder="15 000.00"
                  inputMode="decimal"
                />
              </Field>
              <Field label="Statement day" hint="Usually shown on your monthly statement.">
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
            </>
          ) : null}
        </form>
      </Dialog>
    </>
  )
}
