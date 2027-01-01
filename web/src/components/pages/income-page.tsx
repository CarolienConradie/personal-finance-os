'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, FileText, Pencil, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Input, Select } from '@/components/ui/form'
import IncomeLoading from '@/app/(app)/income/loading'
import { api, type IncomeSource, type Payslip } from '@/lib/finance/api'
import { formatDate, formatMoney, minorToRand, parseRandInput, randInputValue } from '@/lib/finance/format'

interface ReviewForm {
  name: string
  employer: string
  payDate: string
  gross: string
  net: string
  paye: string
  uif: string
  deductions: string
  accountId: string
  /** '' creates a new income; otherwise the id of the income this payslip updates. */
  incomeSourceId: string
}

const statusTone: Record<string, 'emerald' | 'ochre' | 'terracotta' | 'neutral'> = {
  confirmed: 'emerald',
  parsed: 'emerald',
  needs_review: 'ochre',
  failed: 'terracotta',
}

const statusLabel: Record<string, string> = {
  confirmed: 'In income plan',
  parsed: 'Read successfully',
  needs_review: 'Check the fields',
  failed: 'Could not read text',
}

/** Each deduction with its amount, and whatever part of the total the payslip does not name. */
function DeductionBreakdown({ payslip, form }: { payslip: Payslip; form: ReviewForm }) {
  const total = parseRandInput(form.deductions) ?? 0
  const listed = payslip.deductions.length > 0
    ? payslip.deductions
    : [
        { label: 'PAYE', amount_minor: parseRandInput(form.paye) ?? 0 },
        { label: 'UIF', amount_minor: parseRandInput(form.uif) ?? 0 },
      ].filter((deduction) => deduction.amount_minor > 0)
  const unlisted = total - listed.reduce((sum, deduction) => sum + deduction.amount_minor, 0)
  const rows = unlisted > 0 ? [...listed, { label: 'Other deductions', amount_minor: unlisted }] : listed

  if (rows.length === 0) return null

  return (
    <div className="rounded-2xl bg-surface-muted p-4 sm:col-span-2">
      <p className="text-xs font-medium text-ink">Where your deductions went</p>
      <ul className="mt-2 divide-y divide-line/60 text-sm">
        {rows.map((deduction, index) => (
          <li key={index} className="flex justify-between gap-4 py-2">
            <span className="text-ink-muted">{deduction.label}</span>
            <span className="shrink-0 text-ink tnum">{formatMoney(deduction.amount_minor, { decimals: 2 })}</span>
          </li>
        ))}
      </ul>
      {unlisted < 0 && total > 0 ? (
        <p className="mt-2 text-xs text-ochre">
          These add up to {formatMoney(-unlisted, { decimals: 2 })} more than the total deductions above, so check them
          against the payslip.
        </p>
      ) : null}
    </div>
  )
}

export function IncomePage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [review, setReview] = useState<Payslip | null>(null)
  const [form, setForm] = useState<ReviewForm | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Payslip | null>(null)
  const [editSource, setEditSource] = useState<IncomeSource | null>(null)
  const [deleteSource, setDeleteSource] = useState<IncomeSource | null>(null)
  const [sourceForm, setSourceForm] = useState({ name: '', amount: '', day: '', accountId: '' })

  const { data, isLoading, isError } = useQuery({ queryKey: ['payslips'], queryFn: api.payslips })
  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
  const incomeSourcesQuery = useQuery({ queryKey: ['income-sources'], queryFn: api.incomeSources })

  const payslips = data?.data.payslips ?? []
  const summary = data?.data.summary
  const accounts = accountsQuery.data?.data ?? []
  const incomeSources = incomeSourcesQuery.data?.data ?? []

  const upload = useMutation({
    mutationFn: (file: File) => api.uploadPayslip(file),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: ['payslips'] })
      openReview(response.data)
      toast.success('Payslip read — review the numbers before saving')
    },
    onError: () => toast.error('Could not upload that PDF. Please try a different file.'),
  })

  const reread = useMutation({
    mutationFn: (payslip: Payslip) => api.reparsePayslip(payslip.id),
    onSuccess: async (response) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['payslips'] }),
        queryClient.invalidateQueries({ queryKey: ['income-sources'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
      ])
      openReview(response.data)
      toast.success('Payslip read again — review the numbers before saving')
    },
    onError: () => toast.error('Could not read that payslip again. Check the file and try again.'),
  })

  const apply = useMutation({
    mutationFn: () => {
      if (!review || !form) throw new Error('No payslip selected')
      const netMinor = parseRandInput(form.net)

      if (!netMinor) throw new Error('A net amount is required')

      return api.applyPayslip(review.id, {
        name: form.name.trim() || null,
        employer: form.employer.trim() || null,
        net_minor: netMinor,
        gross_minor: parseRandInput(form.gross),
        paye_minor: parseRandInput(form.paye),
        uif_minor: parseRandInput(form.uif),
        deductions_minor: parseRandInput(form.deductions),
        pay_date: form.payDate,
        period_start: review.period_start,
        period_end: review.period_end,
        account_id: form.accountId ? Number(form.accountId) : null,
        income_source_id: form.incomeSourceId ? Number(form.incomeSourceId) : null,
      })
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['payslips'] }),
        queryClient.invalidateQueries({ queryKey: ['income-sources'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
      ])
      toast.success(form?.incomeSourceId ? 'Income updated from this payslip' : 'Income added to your plan')
      setReview(null)
      setForm(null)
    },
    onError: () => toast.error('Could not save the income source. Check the net amount and date.'),
  })

  const invalidateIncome = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['income-sources'] }),
      queryClient.invalidateQueries({ queryKey: ['payslips'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
      queryClient.invalidateQueries({ queryKey: ['forecast'] }),
    ])
  }

  const saveSource = useMutation({
    mutationFn: ({ id, ...payload }: { id: number; name?: string; net_amount_minor?: number; expected_day?: number; account_id?: number | null }) =>
      api.updateIncomeSource(id, payload),
    onSuccess: async () => {
      await invalidateIncome()
      setEditSource(null)
      toast.success('Income updated')
    },
    onError: () => toast.error('Could not update that income.'),
  })

  const removeSource = useMutation({
    mutationFn: (id: number) => api.deleteIncomeSource(id),
    onSuccess: async () => {
      await invalidateIncome()
      setDeleteSource(null)
      toast.success('Income removed')
    },
    onError: () => toast.error('Could not remove that income.'),
  })

  const remove = useMutation({
    mutationFn: (payslip: Payslip) => api.deletePayslip(payslip.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['payslips'] })
      setDeleteTarget(null)
      toast.success('Payslip removed')
    },
    onError: () => toast.error('Could not remove that payslip'),
  })

  const updateOccurrence = useMutation({
    mutationFn: (payload: { id: number; expected_date: string }) =>
      api.updateIncomeOccurrence(payload.id, { expected_date: payload.expected_date }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['income-sources'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
      ])
      toast.success('Expected date updated')
    },
    onError: () => toast.error('Could not update that expected date'),
  })

  const deleteOccurrence = useMutation({
    mutationFn: (id: number) => api.deleteIncomeOccurrence(id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['income-sources'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['forecast'] }),
      ])
      toast.success('Expected income removed')
    },
    onError: () => toast.error('Could not remove that expected income'),
  })

  function openReview(payslip: Payslip) {
    const employer = payslip.employer ?? ''
    setReview(payslip)
    setForm({
      name: employer ? `${employer} salary` : 'Salary',
      employer,
      payDate: payslip.pay_date ?? new Date().toISOString().slice(0, 10),
      gross: randInputValue(payslip.gross_minor),
      net: randInputValue(payslip.net_minor),
      paye: randInputValue(payslip.paye_minor),
      uif: randInputValue(payslip.uif_minor),
      deductions: randInputValue(payslip.deductions_minor),
      accountId: accounts[0] ? String(accounts[0].id) : '',
      // Default to updating the income this payslip already feeds, or the only one
      // there is, so a monthly payslip tops up the same salary instead of stacking up
      // a new one every month.
      incomeSourceId: String(
        payslip.income_source?.id
          ?? incomeSources.find(
            (source) => source.name.toLowerCase() === (employer ? `${employer} salary` : 'Salary').toLowerCase(),
          )?.id
          ?? (incomeSources.length === 1 ? incomeSources[0].id : ''),
      ),
    })
  }

  function handleFile(file: File | undefined) {
    if (!file) return
    if (file.type !== 'application/pdf') {
      toast.error('Please choose a PDF payslip')
      return
    }
    upload.mutate(file)
    if (inputRef.current) inputRef.current.value = ''
  }

  if (isLoading) {
    return <IncomeLoading />
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Latest net pay</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">
            {summary?.latest_net_minor ? formatMoney(summary.latest_net_minor) : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {summary?.latest_pay_date ? `Paid ${formatDate(summary.latest_pay_date)}` : 'Upload a payslip to begin'}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Latest gross</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">
            {summary?.latest_gross_minor ? formatMoney(summary.latest_gross_minor) : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-muted">Before deductions</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Net this tax year</p>
          <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">
            {summary ? formatMoney(summary.tax_year_net_minor) : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {summary?.tax_year_label ? `${summary.tax_year_label} · ${formatMoney(summary.tax_year_paye_minor)} PAYE` : 'No tax year configured'}
          </p>
        </Card>
      </div>

      {isError ? (
        <Card>
          <EmptyState title="Could not load payslips" description="Check that the API is running." />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            {incomeSources.length > 0 ? (
              <Card>
                <CardHeader
                  title="Planned income"
                  subtitle="Expected pays and when they land. Adjust December if it arrives early."
                />
                <CardContent>
                  <div className="space-y-4">
                    {incomeSources.map((source) => (
                      <div key={source.id} className="rounded-2xl border border-line/70 bg-surface/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium text-ink">{source.name}</p>
                            <p className="text-xs text-ink-muted">
                              {source.account?.name ?? 'No account linked'}
                              {source.kind_label ? ` · ${source.kind_label}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <p className="text-sm font-medium text-ink tnum">{formatMoney(source.net_amount_minor)}</p>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="size-9 px-0 text-ink-muted hover:text-ink"
                              aria-label={`Edit ${source.name}`}
                              onClick={() => {
                                setEditSource(source)
                                setSourceForm({
                                  name: source.name,
                                  amount: randInputValue(source.net_amount_minor),
                                  day: source.expected_day ? String(source.expected_day) : '',
                                  accountId: source.account ? String(source.account.id) : '',
                                })
                              }}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="size-9 px-0 text-ink-muted hover:text-terracotta"
                              aria-label={`Remove ${source.name}`}
                              onClick={() => setDeleteSource(source)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </div>
                        <ul className="mt-3 divide-y divide-line/60">
                          {source.occurrences.slice(0, 5).map((occurrence, idx) => {
                            const occId = occurrence.id
                            const occDate = occurrence.expected_date
                            const occAmount = occurrence.expected_amount_minor
                            return (
                              <li key={occId ?? `${source.id}-${idx}`} className="flex flex-wrap items-center gap-2 py-2.5 first:pt-0 last:pb-0">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald/10 text-emerald">
                                  <CalendarDays className="size-4" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-ink">{occDate ? formatDate(occDate) : '—'}</p>
                                  <p className="text-xs text-ink-muted tnum">
                                    {occAmount !== undefined && occAmount !== null ? formatMoney(occAmount) : '—'}
                                    {occurrence.status && occurrence.status !== 'expected' ? ` · ${occurrence.status}` : ''}
                                  </p>
                                </div>
                                <Input
                                  type="date"
                                  className="h-9 w-40 shrink-0"
                                  defaultValue={occDate ?? ''}
                                  onBlur={(event) => {
                                    const next = event.target.value
                                    if (next && occDate && next !== occDate && occId !== undefined) {
                                      updateOccurrence.mutate({ id: occId, expected_date: next })
                                    }
                                  }}
                                  disabled={updateOccurrence.isPending || occId === undefined}
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="size-9 px-0 text-ink-muted hover:text-terracotta"
                                  aria-label="Remove expected income"
                                  onClick={() => {
                                    if (occId !== undefined) deleteOccurrence.mutate(occId)
                                  }}
                                  disabled={deleteOccurrence.isPending || occId === undefined}
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader
                title="Payslips"
                subtitle="Upload a PDF and Finance OS will read the income, PAYE and UIF for you"
                action={<Badge tone="neutral">{payslips.length} uploaded</Badge>}
              />
              <CardContent>
                {payslips.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="size-5" />}
                    title="No payslips yet"
                    description="Upload your latest payslip. The numbers are read from the PDF and you review them before anything is saved."
                  />
                ) : (
                  <ul className="divide-y divide-line/60">
                    {payslips.map((payslip) => (
                      <li key={payslip.id} className="flex flex-wrap items-center gap-2 py-3.5 first:pt-0 last:pb-0">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sage/20 text-emerald">
                          <FileText className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-ink">{payslip.employer ?? payslip.original_filename}</p>
                          <p className="text-xs text-ink-muted tnum">
                            {payslip.pay_date ? formatDate(payslip.pay_date) : 'Date not read'}
                            {payslip.net_minor ? ` · ${formatMoney(payslip.net_minor)} net` : ''}
                            {payslip.gross_minor ? ` · ${formatMoney(payslip.gross_minor)} gross` : ''}
                          </p>
                        </div>
                        <Badge tone={statusTone[payslip.parse_status] ?? 'neutral'}>
                          {statusLabel[payslip.parse_status] ?? 'Uploaded'}
                        </Badge>
                        {payslip.parse_status === 'needs_review' || payslip.parse_status === 'failed' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="size-9 px-0 text-ink-muted"
                            aria-label="Read payslip again"
                            onClick={() => reread.mutate(payslip)}
                            disabled={reread.isPending}
                          >
                            <RefreshCw className="size-3.5" />
                          </Button>
                        ) : null}
                        <Button variant="secondary" size="sm" onClick={() => openReview(payslip)}>
                          Review
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-9 px-0 text-ink-muted hover:text-terracotta"
                          onClick={() => setDeleteTarget(payslip)}
                          aria-label="Delete payslip"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="relative overflow-hidden">
              <div className="pointer-events-none absolute -right-10 -top-12 size-36 rounded-full bg-emerald/10 blur-2xl" />
              <CardHeader title="Add a payslip" subtitle="PDF only · numbers read before saving" />
              <CardContent>
                <label className="group flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-emerald/30 bg-emerald/[0.04] px-6 py-10 text-center transition hover:border-emerald/50 hover:bg-emerald/[0.07]">
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-surface text-emerald shadow-sm">
                    <Upload className="size-5" />
                  </span>
                  <span className="mt-4 text-sm font-medium text-ink">
                    {upload.isPending ? 'Reading your payslip…' : 'Choose a PDF payslip'}
                  </span>
                  <span className="mt-1 text-xs text-ink-muted">We look for gross, net, PAYE and UIF</span>
                  <input
                    ref={inputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    disabled={upload.isPending}
                    onChange={(event) => handleFile(event.target.files?.[0])}
                  />
                </label>

                <div className="mt-5 flex gap-2.5 rounded-2xl bg-sand/60 p-3.5 text-xs leading-relaxed text-ink-muted">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-ochre" />
                  <p>
                    Text is extracted with the PDF parser already in the project. If a payslip uses an unusual layout,
                    you can correct every number in the review step.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader title="Bank statements" subtitle="Bring in a whole account at once" />
              <CardContent className="space-y-3 pt-1">
                <p className="text-sm leading-relaxed text-ink-muted">
                  Upload a PDF, Excel or CSV statement on the Bank statements page. Rows are checked for duplicates and
                  reviewed before they are added to your transaction ledger.
                </p>
                <Button variant="secondary" size="sm" onClick={() => router.push('/imports')}>
                  Import a statement
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <Dialog
        open={review !== null && form !== null}
        onOpenChange={(open) => {
          if (!open) {
            setReview(null)
            setForm(null)
          }
        }}
        title="Review what we read"
        description="Correct anything that looks wrong. Saving creates a monthly income source and a forecast occurrence."
        className="max-w-2xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(null)} disabled={apply.isPending}>
              Cancel
            </Button>
            <Button type="submit" form="payslip-review-form" disabled={apply.isPending || !form?.net}>
              {apply.isPending ? 'Saving…' : 'Use this income'}
            </Button>
          </>
        }
      >
        {form && review ? (
          <form
            id="payslip-review-form"
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              apply.mutate()
            }}
          >
            {review.warnings.length > 0 ? (
              <div className="rounded-2xl bg-ochre/10 p-3.5 text-xs leading-relaxed text-ochre sm:col-span-2">
                {review.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            ) : null}

            <Field label="Employer" className="sm:col-span-2">
              <Input
                value={form.employer}
                onChange={(event) => setForm({ ...form, employer: event.target.value })}
                placeholder="Acme Trading"
              />
            </Field>

            <Field label="Income name">
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>

            <Field label="Pay date">
              <Input
                type="date"
                value={form.payDate}
                onChange={(event) => setForm({ ...form, payDate: event.target.value })}
                required
              />
            </Field>

            <Field label="Gross pay">
              <Input
                value={form.gross}
                onChange={(event) => setForm({ ...form, gross: event.target.value })}
                inputMode="decimal"
                placeholder="0.00"
              />
            </Field>

            <Field label="Net pay" hint={`≈ R${minorToRand(parseRandInput(form.net) ?? 0).toFixed(2)}`}>
              <Input
                value={form.net}
                onChange={(event) => setForm({ ...form, net: event.target.value })}
                inputMode="decimal"
                placeholder="0.00"
                required
              />
            </Field>

            <Field label="PAYE">
              <Input
                value={form.paye}
                onChange={(event) => setForm({ ...form, paye: event.target.value })}
                inputMode="decimal"
                placeholder="0.00"
              />
            </Field>

            <Field label="UIF">
              <Input
                value={form.uif}
                onChange={(event) => setForm({ ...form, uif: event.target.value })}
                inputMode="decimal"
                placeholder="0.00"
              />
            </Field>

            <Field label="Total deductions">
              <Input
                value={form.deductions}
                onChange={(event) => setForm({ ...form, deductions: event.target.value })}
                inputMode="decimal"
                placeholder="0.00"
              />
            </Field>

            <DeductionBreakdown payslip={review} form={form} />

            {incomeSources.length > 0 ? (
              <Field
                label="Apply to"
                className="sm:col-span-2"
                hint="Updating keeps one income and moves its amount and pay day to this payslip."
              >
                <Select
                  value={form.incomeSourceId}
                  onChange={(event) => setForm({ ...form, incomeSourceId: event.target.value })}
                >
                  <option value="">Add as a new income</option>
                  {incomeSources.map((source) => (
                    <option key={source.id} value={source.id}>
                      Update “{source.name}”
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <Field label="Paid into" hint="Optional — links the income for your records.">
              <Select value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })}>
                <option value="">No account</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>

            {review.text_preview ? (
              <details className="sm:col-span-2">
                <summary className="cursor-pointer text-xs font-medium text-ink-muted">Show extracted text</summary>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-muted p-3 text-[0.68rem] leading-relaxed text-ink-muted">
                  {review.text_preview}
                </pre>
              </details>
            ) : null}
          </form>
        ) : null}
      </Dialog>

      <Dialog
        open={editSource !== null}
        onOpenChange={(open) => !open && setEditSource(null)}
        title="Edit income"
        description={editSource?.name}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditSource(null)} disabled={saveSource.isPending}>
              Cancel
            </Button>
            <Button
              disabled={saveSource.isPending || !sourceForm.name.trim()}
              onClick={() => {
                if (!editSource) return
                const amount = parseRandInput(sourceForm.amount)
                const day = Number(sourceForm.day)
                saveSource.mutate({
                  id: editSource.id,
                  name: sourceForm.name.trim(),
                  ...(amount ? { net_amount_minor: amount } : {}),
                  ...(Number.isInteger(day) && day >= 1 && day <= 31 ? { expected_day: day } : {}),
                  account_id: sourceForm.accountId ? Number(sourceForm.accountId) : null,
                })
              }}
            >
              {saveSource.isPending ? 'Saving…' : 'Save income'}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            <Input
              value={sourceForm.name}
              onChange={(event) => setSourceForm({ ...sourceForm, name: event.target.value })}
            />
          </Field>

          <Field label="Net amount">
            <Input
              value={sourceForm.amount}
              onChange={(event) => setSourceForm({ ...sourceForm, amount: event.target.value })}
              inputMode="decimal"
              placeholder="0.00"
            />
          </Field>

          <Field label="Pay day" hint="Moved earlier when it lands on a weekend or public holiday.">
            <Input
              value={sourceForm.day}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, day: event.target.value.replace(/\D/g, '').slice(0, 2) })
              }
              inputMode="numeric"
              placeholder="25"
            />
          </Field>

          <Field label="Paid into" className="sm:col-span-2">
            <Select
              value={sourceForm.accountId}
              onChange={(event) => setSourceForm({ ...sourceForm, accountId: event.target.value })}
            >
              <option value="">No account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={deleteSource !== null}
        onOpenChange={(open) => !open && setDeleteSource(null)}
        title="Remove this income?"
        description="Its expected pays are removed from your forecast. Transactions already in your accounts are not touched, and any payslip it came from keeps its file."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteSource(null)} disabled={removeSource.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => deleteSource && removeSource.mutate(deleteSource.id)}
              disabled={removeSource.isPending}
            >
              {removeSource.isPending ? 'Removing…' : 'Remove income'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          {deleteSource ? `“${deleteSource.name}” will be removed from your plan.` : null}
        </p>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Remove this payslip?"
        description="The PDF is deleted. Any income source already created from it stays in your plan."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={remove.isPending}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
              disabled={remove.isPending}
            >
              {remove.isPending ? 'Removing…' : 'Remove payslip'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          {deleteTarget?.original_filename ? `“${deleteTarget.original_filename}”` : 'This payslip'} will be removed from
          your documents.
        </p>
      </Dialog>
    </div>
  )
}
