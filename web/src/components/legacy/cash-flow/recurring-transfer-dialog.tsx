'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/legacy/ui/button'
import { Dialog } from '@/components/legacy/ui/dialog'
import { Field, Input, Select } from '@/components/legacy/ui/form'
import { api, type Category } from '@/lib/legacy/api'
import { parseRandInput } from '@/lib/legacy/format'

function nextPaymentDate(day: number): string {
  const today = new Date()
  const date = new Date(today.getFullYear(), today.getMonth(), day)

  if (date < new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
    date.setMonth(date.getMonth() + 1)
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function RecurringTransferDialog() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [beneficiary, setBeneficiary] = useState('')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [day, setDay] = useState('25')
  const [startDate, setStartDate] = useState('')
  const [kind, setKind] = useState<'housing' | 'debit_order' | 'other'>('housing')
  const [notes, setNotes] = useState('')
  const queryClient = useQueryClient()

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.accounts(),
  })
  const { data: incomeData } = useQuery({
    queryKey: ['income-sources'],
    queryFn: () => api.incomeSources(),
  })
  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.categories(),
  })

  const accounts = accountsData?.data.filter((account) => account.type !== 'credit_card') ?? []
  const payday = incomeData?.data[0]?.expected_day ?? 25
  const categories: Category[] = (categoriesData?.data ?? []).flatMap((root) => [root, ...(root.children ?? [])])
    .filter((category) => category.type === 'expense' || category.type === 'transfer')

  const save = useMutation({
    mutationFn: () =>
      api.createRecurringTransfer({
        name: name.trim(),
        beneficiary_name: beneficiary.trim(),
        amount_minor: parseRandInput(amount) ?? 0,
        account_id: Number(accountId),
        category_id: categoryId ? Number(categoryId) : null,
        frequency: 'monthly',
        interval_count: 1,
        interval_days: null,
        day_of_month: Number(day),
        start_date: startDate,
        kind,
        notes: notes.trim() || undefined,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['recurring-payments'] }),
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
        queryClient.invalidateQueries({ queryKey: ['reminders'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
      toast.success('Recurring transfer added')
      setOpen(false)
    },
    onError: () => toast.error('Could not add that recurring transfer.'),
  })

  function showDialog() {
    const defaultAccount = accounts.find((account) => account.type === 'cheque') ?? accounts[0]
    const defaultDay = String(payday)

    setName('')
    setBeneficiary('')
    setAmount('')
    setAccountId(defaultAccount ? String(defaultAccount.id) : '')
    setCategoryId('')
    setDay(defaultDay)
    setStartDate(nextPaymentDate(payday))
    setKind('housing')
    setNotes('')
    setOpen(true)
  }

  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={showDialog}>
        <Plus className="size-3.5" />
        Add recurring transfer
      </Button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Add recurring transfer"
        description="Transfers to people are excluded from budget envelopes but still appear in cash flow and reminders."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="recurring-transfer-form"
              disabled={save.isPending || !name.trim() || !beneficiary.trim() || !accountId || Number(day) < 1 || Number(day) > 31}
            >
              {save.isPending ? 'Saving…' : 'Add transfer'}
            </Button>
          </>
        }
      >
        <form
          id="recurring-transfer-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Name">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Flat repayment to family" />
          </Field>
          <Field label="Beneficiary">
            <Input value={beneficiary} onChange={(event) => setBeneficiary(event.target.value)} placeholder="Family" />
          </Field>
          <Field label="Amount">
            <Input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="5000.00" inputMode="decimal" />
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
          <Field label="Day of month" hint={`Payday is ${payday} in your income sources.`}>
            <Input
              value={day}
              onChange={(event) => {
                const value = event.target.value.replace(/\D/g, '').slice(0, 2)
                setDay(value)
                if (value) {
                  setStartDate(nextPaymentDate(Number(value)))
                }
              }}
              inputMode="numeric"
            />
          </Field>
          <Field label="First payment">
            <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </Field>
          <Field label="Type">
            <Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
              <option value="housing">Housing</option>
              <option value="debit_order">Debit order</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Notes" hint="Optional">
            <Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Monthly flat repayment" />
          </Field>
        </form>
      </Dialog>
    </>
  )
}
