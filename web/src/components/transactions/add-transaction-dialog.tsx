'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/form'
import { api, type Category } from '@/lib/finance/api'
import { parseRandInput } from '@/lib/finance/format'

const typeOptions = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'interest', label: 'Interest received' },
  { value: 'fee', label: 'Bank fee' },
  { value: 'growth', label: 'Investment growth' },
]

function categoryTypeFor(type: string) {
  if (type === 'income' || type === 'interest') return 'income'
  if (type === 'expense' || type === 'fee') return 'expense'
  return 'transfer'
}

function flattenCategories(categories: Category[], parent?: string): Array<{ id: number; label: string }> {
  return categories.flatMap((category) => {
    const label = parent ? `${parent} › ${category.name}` : category.name
    return [{ id: category.id, label }, ...flattenCategories(category.children ?? [], label)]
  })
}

export function AddTransactionDialog() {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState('expense')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [occurredOn, setOccurredOn] = useState('')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const queryClient = useQueryClient()

  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: api.accounts, enabled: open })
  const categoriesQuery = useQuery({ queryKey: ['categories'], queryFn: api.categories, enabled: open })

  const accounts = accountsQuery.data?.data ?? []
  const categories = categoriesQuery.data?.data ?? []
  const options = flattenCategories(
    categories.filter((category) => category.type === categoryTypeFor(type)),
  )

  const create = useMutation({
    mutationFn: () =>
      api.createTransaction({
        account_id: Number(accountId),
        category_id: categoryId ? Number(categoryId) : null,
        occurred_on: occurredOn,
        description: description.trim(),
        reference: reference.trim() || null,
        notes: notes.trim() || null,
        amount_minor: parseRandInput(amount) ?? 0,
        type,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['budget'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
        queryClient.invalidateQueries({ queryKey: ['reconciliation'] }),
        queryClient.invalidateQueries({ queryKey: ['reminders'] }),
      ])
      toast.success('Transaction added')
      setOpen(false)
      reset()
    },
    onError: () => toast.error('Could not add the transaction. Check the account and amount.'),
  })

  function reset() {
    setType('expense')
    setAccountId('')
    setCategoryId('')
    setOccurredOn('')
    setDescription('')
    setAmount('')
    setReference('')
    setNotes('')
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setOccurredOn(new Date().toISOString().slice(0, 10))
      setAccountId(accounts[0] ? String(accounts[0].id) : '')
    } else {
      reset()
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Add transaction
      </Button>

      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        title="Add a transaction"
        description="Capture something you spent or received. Enter the amount as a positive number — we'll handle the direction."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-transaction-form"
              disabled={create.isPending || !accountId || !description.trim() || !parseRandInput(amount)}
            >
              {create.isPending ? 'Adding…' : 'Add transaction'}
            </Button>
          </>
        }
      >
        <form
          id="add-transaction-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            create.mutate()
          }}
        >
          <Field label="What happened">
            <Select
              value={type}
              onChange={(event) => {
                setType(event.target.value)
                setCategoryId('')
              }}
            >
              {typeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Account">
            <Select value={accountId} onChange={(event) => setAccountId(event.target.value)} required>
              <option value="">Choose an account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Date">
            <Input type="date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} required />
          </Field>

          <Field label="Amount">
            <Input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
              inputMode="decimal"
              required
            />
          </Field>

          <Field label="Description" className="sm:col-span-2">
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Woolworths groceries"
              required
            />
          </Field>

          <Field label="Category (optional)" className="sm:col-span-2">
            <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">No category</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Reference (optional)">
            <Input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Card purchase" />
          </Field>

          <Field label="Notes (optional)">
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Anything worth remembering"
              className="min-h-11"
            />
          </Field>
        </form>
      </Dialog>
    </>
  )
}
