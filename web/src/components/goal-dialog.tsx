'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { api, type Category, type Goal } from '@/lib/finance/api'
import { parseRandInput } from '@/lib/finance/format'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { Field, Input, Select } from './ui/form'

interface GoalDialogProps {
  goal: Goal | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

type GoalStatus = 'active' | 'completed' | 'paused'

function amountInput(minor: number): string {
  return (Math.max(0, minor) / 100).toFixed(2)
}

function goalStatus(status: string | undefined): GoalStatus {
  return status === 'paused' || status === 'completed' ? status : 'active'
}

export function GoalDialog({ goal, open, onOpenChange }: GoalDialogProps) {
  const [name, setName] = useState(goal?.name ?? '')
  const [accountId, setAccountId] = useState(goal?.account ? String(goal.account.id) : '')
  const [categoryId, setCategoryId] = useState(goal?.category ? String(goal.category.id) : '')
  const [targetAmount, setTargetAmount] = useState(amountInput(goal?.target_minor ?? 0))
  const [currentAmount, setCurrentAmount] = useState(amountInput(goal?.current_minor ?? 0))
  const [targetDate, setTargetDate] = useState(goal?.target_date ?? '')
  const [monthlyAmount, setMonthlyAmount] = useState(amountInput(goal?.monthly_contribution_minor ?? 0))
  const [priority, setPriority] = useState(String(goal?.priority ?? 3))
  const [status, setStatus] = useState<GoalStatus>(goalStatus(goal?.status))
  const [notes, setNotes] = useState(goal?.notes ?? '')
  const queryClient = useQueryClient()

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.accounts(),
  })
  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.categories(),
  })

  const accounts = accountsData?.data.filter((account) => account.type !== 'credit_card') ?? []
  const categories: Category[] = (categoriesData?.data ?? []).flatMap((root) => [root, ...(root.children ?? [])])
    .filter((category) => category.is_active)
  const selectedAccount = accounts.find((account) => String(account.id) === accountId)
  const currentMinor = selectedAccount ? selectedAccount.balance_minor : (parseRandInput(currentAmount) ?? 0)
  const targetMinor = parseRandInput(targetAmount)
  const monthlyMinor = parseRandInput(monthlyAmount)

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        account_id: accountId ? Number(accountId) : null,
        category_id: categoryId ? Number(categoryId) : null,
        target_minor: targetMinor ?? 0,
        current_minor: currentMinor,
        target_date: targetDate || null,
        monthly_contribution_minor: monthlyMinor ?? 0,
        priority: Number(priority),
        status,
        notes: notes.trim() || null,
      }

      return goal ? api.updateGoal(goal.id, payload) : api.createGoal(payload)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['goals'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
      toast.success(goal ? 'Goal updated' : 'Goal added')
      onOpenChange(false)
    },
    onError: () => toast.error(goal ? 'Could not update that goal.' : 'Could not add that goal.'),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={goal ? 'Edit goal' : 'Add goal'}
      description={
        selectedAccount
          ? `Progress for this goal comes from the ${selectedAccount.name} balance.`
          : 'Give your savings a target, a date and a monthly contribution.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="goal-form"
            disabled={save.isPending || !name.trim() || !targetMinor || targetMinor < 1}
          >
            {save.isPending ? 'Saving…' : goal ? 'Save changes' : 'Add goal'}
          </Button>
        </>
      }
    >
      <form
        id="goal-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate()
        }}
      >
        <Field label="Goal name">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Emergency fund" />
        </Field>
        <Field label="Target amount">
          <Input value={targetAmount} onChange={(event) => setTargetAmount(event.target.value)} placeholder="30000.00" inputMode="decimal" />
        </Field>
        <Field
          label="Already saved"
          hint={selectedAccount ? `Linked to ${selectedAccount.name}; the balance is read automatically.` : 'Enter an amount, or link an account below.'}
        >
          <Input
            value={selectedAccount ? amountInput(currentMinor) : currentAmount}
            onChange={(event) => setCurrentAmount(event.target.value)}
            placeholder="0.00"
            inputMode="decimal"
            disabled={selectedAccount !== undefined}
          />
        </Field>
        <Field label="Monthly saving">
          <Input value={monthlyAmount} onChange={(event) => setMonthlyAmount(event.target.value)} placeholder="3000.00" inputMode="decimal" />
        </Field>
        <Field label="Linked account" hint="Optional; linked goals use the account balance.">
          <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">No account</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Category" hint="Optional">
          <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Uncategorised</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Target date" hint="Optional">
          <Input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} />
        </Field>
        <Field label="Priority" hint="1 is highest">
          <Select value={priority} onChange={(event) => setPriority(event.target.value)}>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(event) => setStatus(event.target.value as GoalStatus)}>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
          </Select>
        </Field>
        <Field label="Notes" hint="Optional">
          <Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Why this goal matters" />
        </Field>
      </form>
    </Dialog>
  )
}
