'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Landmark,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/legacy/ui/badge'
import { Button } from '@/components/legacy/ui/button'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { Dialog } from '@/components/legacy/ui/dialog'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { Input, Select } from '@/components/legacy/ui/form'
import ImportsLoading from '@/app/(app)/imports/loading'
import {
  ApiError,
  api,
  type Category,
  type CommitImportRow,
  type ImportBatch,
  type ImportRow,
} from '@/lib/legacy/api'
import { formatDate, formatMoney, parseRandInput, randInputValue } from '@/lib/legacy/format'
import { cn } from '@/lib/legacy/utils'

type DraftRow = {
  id: number
  occurredOn: string
  description: string
  amount: string
  type: string
  direction: 'credit' | 'debit'
  categoryId: string
  status: ImportRow['status']
  error: string | null
  balanceMinor: number | null
  included: boolean
}

const typeOptions = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'fee', label: 'Bank fee' },
  { value: 'interest', label: 'Interest' },
  { value: 'transfer', label: 'Transfer' },
]

function apiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    try {
      const body = JSON.parse(error.message) as { message?: string }
      if (body.message) return body.message
    } catch {}
  }

  return fallback
}

const statusTone: Record<string, 'emerald' | 'ochre' | 'terracotta' | 'slate' | 'neutral'> = {
  review: 'ochre',
  imported: 'emerald',
  failed: 'terracotta',
  uploaded: 'neutral',
  parsing: 'slate',
  cancelled: 'neutral',
}

const statusLabel: Record<string, string> = {
  review: 'Needs review',
  imported: 'Imported',
  failed: 'Could not read',
  uploaded: 'Uploaded',
  parsing: 'Reading',
  cancelled: 'Cancelled',
}

const HISTORY_PAGE_SIZE = 8

function detectedAccountId(filename: string, batches: ImportBatch[]): number | null {
  const accountNumber = filename.match(/_(\d{8,})_/)?.[1]
  if (!accountNumber) return null

  const known = batches.find(
    (batch) => batch.account && batch.original_filename.includes(accountNumber),
  )

  return known?.account?.id ?? null
}

const rowStatusTone: Record<string, 'emerald' | 'ochre' | 'terracotta' | 'slate' | 'neutral'> = {
  ready: 'emerald',
  duplicate: 'ochre',
  invalid: 'terracotta',
  imported: 'emerald',
  ignored: 'neutral',
  pending: 'neutral',
}

export function ImportsPage() {
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [accountId, setAccountId] = useState('')
  const [activeBatch, setActiveBatch] = useState<ImportBatch | null>(null)
  const [draftRows, setDraftRows] = useState<DraftRow[]>([])
  const [openingId, setOpeningId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ImportBatch | null>(null)
  const [historyPage, setHistoryPage] = useState(1)

  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
  const categoriesQuery = useQuery({ queryKey: ['categories'], queryFn: api.categories })
  const importsQuery = useQuery({ queryKey: ['imports'], queryFn: api.imports })

  const accounts = accountsQuery.data?.data ?? []
  const categories = categoriesQuery.data?.data ?? []
  const imports = importsQuery.data?.data ?? []
  const selectedAccountId = accountId || (accounts[0] ? String(accounts[0].id) : '')
  const totalHistoryPages = Math.max(1, Math.ceil(imports.length / HISTORY_PAGE_SIZE))
  const currentHistoryPage = Math.min(historyPage, totalHistoryPages)
  const visibleImports = imports.slice(
    (currentHistoryPage - 1) * HISTORY_PAGE_SIZE,
    currentHistoryPage * HISTORY_PAGE_SIZE,
  )

  const upload = useMutation({
    mutationFn: ({ file, targetAccountId }: { file: File; targetAccountId: number }) =>
      api.uploadStatement(targetAccountId, file),
    onSuccess: async (response) => {
      setActiveBatch(response.data)
      setDraftRows(toDraftRows(response.data.rows ?? []))
      setHistoryPage(1)

      await queryClient.invalidateQueries({ queryKey: ['imports'] })

      if (response.data.status === 'failed') {
        toast.error('That file could not be read. Try a CSV or Excel export.')
      } else {
        toast.success(`${response.data.rows_total} rows found — review before importing`)
      }
    },
    onError: () => toast.error('Could not upload that statement. Check the file type and try again.'),
  })

  const openBatch = useMutation({
    mutationFn: (id: number) => api.importBatch(id),
    onMutate: (id) => setOpeningId(id),
    onSuccess: (response) => {
      setActiveBatch(response.data)
      setDraftRows(toDraftRows(response.data.rows ?? []))
      setOpeningId(null)
    },
    onError: () => {
      setOpeningId(null)
      toast.error('Could not open that import')
    },
  })

  const commit = useMutation({
    mutationFn: (rows: CommitImportRow[]) => {
      if (!activeBatch) throw new Error('No import selected')

      return api.commitImport(activeBatch.id, rows)
    },
    onSuccess: async (response) => {
      resetActive()
      setHistoryPage(1)

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['imports'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['budget'] }),
        queryClient.invalidateQueries({ queryKey: ['cashflow'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
      ])

      const skipped = response.data.duplicates_skipped ?? 0
      toast.success(
        skipped > 0
          ? `${response.data.rows_imported} new transactions imported · ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped`
          : `${response.data.rows_imported} transactions imported`,
      )
    },
    onError: (error) =>
      toast.error(apiErrorMessage(error, 'Could not import those rows. Check the highlighted amounts and dates.')),
  })

  const remove = useMutation({
    mutationFn: (batch: ImportBatch) => api.deleteImport(batch.id),
    onSuccess: async () => {
      if (activeBatch?.id === deleteTarget?.id) resetActive()
      setDeleteTarget(null)
      await queryClient.invalidateQueries({ queryKey: ['imports'] })
      toast.success('Import removed')
    },
    onError: () => toast.error('Could not remove that import'),
  })

  const includedRows = draftRows.filter((row) => row.included && row.status === 'ready')
  const invalidIncluded = includedRows.some((row) => rowIssue(row) !== null)
  const importedTotal = imports.reduce((total, batch) => total + batch.rows_imported, 0)
  const reviewTotal = imports.filter((batch) => batch.status === 'review').length

  function handleFile(file: File | undefined) {
    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''

    if (!['pdf', 'csv', 'txt', 'xlsx', 'xls'].includes(extension)) {
      toast.error('Choose a PDF, XLSX, XLS, CSV or TXT statement')
      return
    }

    if (!selectedAccountId) {
      toast.error('Choose the account this statement belongs to')
      return
    }

    let targetAccountId = Number(selectedAccountId)
    const detected = detectedAccountId(file.name, imports)

    if (detected !== null && detected !== targetAccountId) {
      const account = accounts.find((item) => item.id === detected)
      targetAccountId = detected
      setAccountId(String(detected))
      toast.info(`Detected ${account?.name ?? 'another account'} from this filename`)
    }

    upload.mutate({ file, targetAccountId })

    if (inputRef.current) inputRef.current.value = ''
  }

  function resetActive() {
    setActiveBatch(null)
    setDraftRows([])
  }

  function updateRow(id: number, patch: Partial<DraftRow>) {
    setDraftRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function changeType(row: DraftRow, type: string) {
    updateRow(row.id, {
      type,
      categoryId: '',
      direction:
        type === 'income' || type === 'interest'
          ? 'credit'
          : type === 'expense' || type === 'fee'
            ? 'debit'
            : row.direction,
    })
  }

  function submit() {
    if (includedRows.length === 0) {
      toast.error('Select at least one row to import')
      return
    }

    if (invalidIncluded) {
      toast.error('Every selected row needs a date, description and amount')
      return
    }

    commit.mutate(
      includedRows.map((row) => ({
        id: row.id,
        occurred_on: row.occurredOn,
        description: row.description.trim(),
        amount_minor: positiveMinor(row.amount) ?? 0,
        type: row.type,
        direction: row.direction,
        category_id: row.categoryId ? Number(row.categoryId) : null,
      })),
    )
  }

  if (importsQuery.isLoading) {
    return <ImportsLoading />
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Transactions imported</p>
          <p className="mt-3 font-display text-3xl leading-none text-emerald tnum">{importedTotal}</p>
          <p className="mt-1 text-xs text-ink-muted">Across every statement</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Statements loaded</p>
          <p className="mt-3 font-display text-3xl leading-none text-ink tnum">{imports.length}</p>
          <p className="mt-1 text-xs text-ink-muted">PDF, Excel and CSV files</p>
        </Card>
        <Card className="p-5">
          <p className="text-[0.68rem] uppercase tracking-[0.18em] text-ink-muted/70">Waiting for review</p>
          <p className={cn('mt-3 font-display text-3xl leading-none tnum', reviewTotal > 0 ? 'text-ochre' : 'text-ink')}>
            {reviewTotal}
          </p>
          <p className="mt-1 text-xs text-ink-muted">Nothing is saved until you confirm</p>
        </Card>
      </div>

      {activeBatch ? (
        <ActiveImport
          batch={activeBatch}
          rows={draftRows}
          categories={categories}
          includedCount={includedRows.length}
          invalidIncluded={invalidIncluded}
          isCommitting={commit.isPending}
          onBack={resetActive}
          onUpdateRow={updateRow}
          onChangeType={changeType}
          onSubmit={submit}
          onSelectAll={(selected) =>
            setDraftRows((rows) =>
              rows.map((row) => (row.status === 'ready' ? { ...row, included: selected } : row)),
            )
          }
          onClear={() => setDraftRows((rows) => rows.map((row) => ({ ...row, included: false })))}
        />
      ) : (
        <Card className="relative overflow-hidden">
          <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-emerald/10 blur-3xl" />
          <CardHeader
            title="Import a bank statement"
            subtitle="Choose an account, load a statement and review every row before it touches your ledger"
            action={<Badge tone="emerald">Local only</Badge>}
          />
          <CardContent>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[0.7rem] font-medium uppercase tracking-[0.14em] text-ink-muted/75">
                  Statement account
                </span>
                <Select
                  value={selectedAccountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  disabled={accounts.length === 0}
                >
                  {accounts.length === 0 ? <option value="">Add an account first</option> : null}
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                      {account.institution ? ` · ${account.institution}` : ''}
                    </option>
                  ))}
                </Select>
                <span className="mt-2 block text-xs leading-relaxed text-ink-muted">
                  Repeat the import for each bank account. Each statement stays linked to the account you choose here.
                </span>
              </label>

              <label
                className={cn(
                  'group flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition',
                  accounts.length === 0
                    ? 'cursor-not-allowed border-line bg-surface-muted/60 opacity-60'
                    : 'border-emerald/30 bg-emerald/[0.04] hover:border-emerald/50 hover:bg-emerald/[0.07]',
                )}
              >
                <span className="flex size-12 items-center justify-center rounded-2xl bg-surface text-emerald shadow-sm">
                  <Upload className="size-5" />
                </span>
                <span className="mt-4 text-sm font-medium text-ink">
                  {upload.isPending ? 'Reading your statement…' : 'Choose a statement file'}
                </span>
                <span className="mt-1 text-xs text-ink-muted">PDF, XLSX, XLS, CSV or TXT · max 20 MB</span>
                <span className="mt-3 flex items-center gap-1.5 text-[0.68rem] text-ink-muted/70">
                  <ShieldCheck className="size-3.5" /> Parsed on this device, never uploaded to a bank
                </span>
                <input
                  ref={inputRef}
                  type="file"
                  accept="application/pdf,.pdf,.xlsx,.xls,.csv,.txt"
                  className="sr-only"
                  disabled={upload.isPending || accounts.length === 0}
                  onChange={(event) => handleFile(event.target.files?.[0])}
                />
              </label>
            </div>

            <div className="mt-4 flex gap-2.5 rounded-2xl bg-sand/60 p-3.5 text-xs leading-relaxed text-ink-muted">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-ochre" />
              <p>
                We look for date, description, amount and balance columns. Duplicate rows are flagged automatically.
                You correct anything that looks wrong in the review step — nothing is imported until you press import.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Import history"
          subtitle="Open an earlier statement to see what came in"
          action={<Badge tone="neutral">{imports.length} files</Badge>}
        />
        <CardContent className="pt-1">
          {imports.length === 0 ? (
            <EmptyState
              icon={<Landmark className="size-5" />}
              title="No statements yet"
              description="Your first import will appear here, with the account and every row you confirmed."
            />
          ) : (
            <>
              <ul className="divide-y divide-line/60">
                {visibleImports.map((batch) => (
                <li key={batch.id} className="flex flex-wrap items-center gap-3 py-3.5 first:pt-0 last:pb-0">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/5 text-forest">
                    {batch.format === 'pdf' ? <FileText className="size-4" /> : <FileSpreadsheet className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{batch.original_filename}</p>
                    <p className="truncate text-xs text-ink-muted">
                      {batch.account?.name ?? 'Account removed'}
                      {batch.statement_from && batch.statement_to
                        ? ` · ${formatDate(batch.statement_from, 'd MMM')} – ${formatDate(batch.statement_to, 'd MMM yyyy')}`
                        : ''}
                    </p>
                  </div>
                  <div className="text-right text-xs text-ink-muted">
                    <p className="tnum">
                      {batch.rows_imported}/{batch.rows_total} imported
                    </p>
                    <p>{batch.created_at ? formatDate(batch.created_at.slice(0, 10), 'd MMM yyyy') : '—'}</p>
                  </div>
                  <Badge tone={statusTone[batch.status] ?? 'neutral'}>
                    {statusLabel[batch.status] ?? batch.status}
                  </Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={openingId === batch.id}
                    onClick={() => openBatch.mutate(batch.id)}
                  >
                    {openingId === batch.id ? 'Opening…' : 'Open'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-9 px-0 text-ink-muted hover:text-terracotta"
                    onClick={() => setDeleteTarget(batch)}
                    aria-label={`Delete ${batch.original_filename}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
              </ul>
              {totalHistoryPages > 1 ? (
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-line/60 pt-4">
                  <p className="text-xs text-ink-muted tnum">
                    Page {currentHistoryPage} of {totalHistoryPages}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentHistoryPage === 1}
                      onClick={() => setHistoryPage(currentHistoryPage - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentHistoryPage === totalHistoryPages}
                      onClick={() => setHistoryPage(currentHistoryPage + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Remove this import?"
        description="The statement file and its review rows are deleted. Transactions you already imported are kept."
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
              {remove.isPending ? 'Removing…' : 'Remove import'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          {deleteTarget?.original_filename ? `“${deleteTarget.original_filename}”` : 'This statement'} will be removed
          from your import history.
        </p>
      </Dialog>
    </div>
  )
}

function ActiveImport({
  batch,
  rows,
  categories,
  includedCount,
  invalidIncluded,
  isCommitting,
  onBack,
  onUpdateRow,
  onChangeType,
  onSubmit,
  onSelectAll,
  onClear,
}: {
  batch: ImportBatch
  rows: DraftRow[]
  categories: Category[]
  includedCount: number
  invalidIncluded: boolean
  isCommitting: boolean
  onBack: () => void
  onUpdateRow: (id: number, patch: Partial<DraftRow>) => void
  onChangeType: (row: DraftRow, type: string) => void
  onSubmit: () => void
  onSelectAll: (selected: boolean) => void
  onClear: () => void
}) {
  const isReviewing = batch.status === 'review'
  const isImported = batch.status === 'imported'
  const failed = batch.status === 'failed'
  const duplicateRows = rows.filter((row) => row.status === 'duplicate')
  const skippedRows = rows.filter((row) => row.status === 'ignored')
  const importableRows = rows.filter((row) => row.status === 'ready')
  const selectedImportable = importableRows.filter((row) => row.included).length
  const visibleRows = isReviewing
    ? rows.filter((row) => row.status === 'ready' || row.status === 'duplicate' || row.status === 'invalid')
    : rows.filter((row) => row.status === 'imported')

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line/70 bg-surface-muted/45 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface text-emerald shadow-sm">
              {batch.format === 'pdf' ? <FileText className="size-5" /> : <FileSpreadsheet className="size-5" />}
            </span>
            <div className="min-w-0">
              <p className="truncate font-medium text-ink">{batch.original_filename}</p>
              <p className="text-xs text-ink-muted">
                {batch.account?.name ?? 'Account removed'}
                {batch.statement_from && batch.statement_to
                  ? ` · ${formatDate(batch.statement_from)} – ${formatDate(batch.statement_to)}`
                  : ''}
              </p>
            </div>
          </div>
          <Badge tone={statusTone[batch.status] ?? 'neutral'}>{statusLabel[batch.status] ?? batch.status}</Badge>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Badge tone="neutral">{batch.rows_total} rows found</Badge>
          {batch.duplicates_detected > 0 ? (
            <Badge tone="ochre">
              {batch.duplicates_detected} possible {batch.duplicates_detected === 1 ? 'duplicate' : 'duplicates'}
            </Badge>
          ) : null}
          {batch.error_count > 0 ? <Badge tone="terracotta">{batch.error_count} problems</Badge> : null}
          {isImported ? <Badge tone="emerald">{batch.rows_imported} imported</Badge> : null}
        </div>
      </div>

      <CardContent className="pt-5">
        {failed ? (
          <div className="space-y-4">
            <div className="flex gap-2.5 rounded-2xl bg-terracotta/10 p-3.5 text-sm leading-relaxed text-terracotta">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium">This file could not be read automatically.</p>
                <p className="mt-1 text-xs">
                  {batch.errors[0] ?? 'Try a CSV or Excel export from your bank instead.'}
                </p>
              </div>
            </div>

            {batch.text_preview ? (
              <details>
                <summary className="cursor-pointer text-xs font-medium text-ink-muted">Show extracted text</summary>
                <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-muted p-3 text-[0.68rem] leading-relaxed text-ink-muted">
                  {batch.text_preview}
                </pre>
              </details>
            ) : null}

            <Button onClick={onBack}>Try another file</Button>
          </div>
        ) : (
          <>
            {isImported ? (
              <div className="mb-4 flex gap-2.5 rounded-2xl bg-emerald/10 p-3.5 text-sm leading-relaxed text-emerald">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <p>
                  {batch.rows_imported} transactions were added from this statement. Rows you skipped are kept in the
                  import history.
                </p>
              </div>
            ) : null}

            {isReviewing ? (
              <>
                {duplicateRows.length > 0 ? (
                  <div className="mb-4 flex gap-2.5 rounded-2xl bg-ochre/10 p-3.5 text-sm leading-relaxed text-ochre">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <p>
                      {duplicateRows.length} flagged duplicate{duplicateRows.length === 1 ? '' : 's'} found (already in your ledger/previous imports). These are not selected by default.
                    </p>
                  </div>
                ) : null}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line/70 bg-surface-muted/40 p-3.5">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onSelectAll(true)}
                      disabled={importableRows.length === 0}
                    >
                      Select all new rows
                    </Button>
                    <Button variant="ghost" size="sm" onClick={onClear} disabled={includedCount === 0}>
                      Clear
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs text-ink-muted">
                      {includedCount} of {importableRows.length} selected · categories suggested automatically
                    </p>
                    <Button
                      size="sm"
                      onClick={onSubmit}
                      disabled={isCommitting || includedCount === 0 || invalidIncluded}
                    >
                      {isCommitting ? 'Importing…' : `Import ${includedCount} ${includedCount === 1 ? 'row' : 'rows'}`}
                    </Button>
                  </div>
                </div>
              </>
            ) : null}

            {batch.warnings.length > 0 ? (
              <div className="mb-4 rounded-2xl bg-ochre/10 p-3.5 text-xs leading-relaxed text-ochre">
                {batch.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            ) : null}

            <div className="max-h-[62vh] overflow-auto rounded-xl border border-line/70">
              {visibleRows.length === 0 ? (
                <div className="p-8 text-center text-sm text-ink-muted">
                  No new rows to import — everything in this statement was already in your ledger.
                </div>
              ) : (
                <table className="w-full min-w-[1050px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line/70 text-[0.62rem] uppercase tracking-[0.12em] text-ink-muted/60">
                      <th className="sticky top-0 z-10 w-10 bg-surface px-4 py-3 font-medium">
                        <input
                          ref={(node) => {
                            if (node) {
                              node.indeterminate = selectedImportable > 0 && selectedImportable < importableRows.length
                            }
                          }}
                          type="checkbox"
                          checked={importableRows.length > 0 && selectedImportable === importableRows.length}
                          disabled={!isReviewing || importableRows.length === 0}
                          onChange={(event) => onSelectAll(event.target.checked)}
                          className="size-4 rounded border-line accent-emerald"
                          aria-label="Select all new rows"
                        />
                      </th>
                      <th className="sticky top-0 z-10 w-36 bg-surface px-4 py-3 font-medium">Date</th>
                      <th className="sticky top-0 z-10 bg-surface px-4 py-3 font-medium">Description</th>
                      <th className="sticky top-0 z-10 w-32 bg-surface px-4 py-3 font-medium">Type</th>
                      <th className="sticky top-0 z-10 w-32 bg-surface px-4 py-3 font-medium">Amount</th>
                      <th className="sticky top-0 z-10 w-44 bg-surface px-4 py-3 font-medium">Category</th>
                      <th className="sticky top-0 z-10 w-28 bg-surface px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {visibleRows.map((row) => {
                      const readOnly = !isReviewing
                      const options = categoriesFor(categories, row.type)
                      const issue = isReviewing ? rowIssue(row) : null

                      return (
                        <tr
                          key={row.id}
                          className={cn(
                            !row.included && isReviewing && 'opacity-60',
                            issue && row.included && 'bg-terracotta/[0.04]',
                          )}
                        >
                          <td className="px-4 py-3 align-top">
                          <input
                            type="checkbox"
                            checked={row.included}
                            disabled={readOnly || row.status === 'duplicate'}
                            onChange={(event) => onUpdateRow(row.id, { included: event.target.checked })}
                            className="mt-2 size-4 rounded border-line text-emerald accent-emerald"
                            aria-label={`Include row ${row.id}`}
                          />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Input
                            type="date"
                            value={row.occurredOn}
                            disabled={readOnly}
                            onChange={(event) => onUpdateRow(row.id, { occurredOn: event.target.value })}
                            className="h-9 px-2 text-xs"
                          />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Input
                            value={row.description}
                            disabled={readOnly}
                            onChange={(event) => onUpdateRow(row.id, { description: event.target.value })}
                            className="h-9 px-2 text-xs"
                          />
                          {issue && row.included ? (
                            <p className="mt-1 text-[0.65rem] text-terracotta">{issue}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Select
                            value={row.type}
                            disabled={readOnly}
                            onChange={(event) => onChangeType(row, event.target.value)}
                            className="h-9 px-2 text-xs"
                          >
                            {typeOptions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </Select>
                          {row.type === 'transfer' ? (
                            <Select
                              value={row.direction}
                              disabled={readOnly}
                              onChange={(event) =>
                                onUpdateRow(row.id, { direction: event.target.value as 'credit' | 'debit' })
                              }
                              className="mt-1 h-8 px-2 text-[0.68rem]"
                            >
                              <option value="debit">Money out</option>
                              <option value="credit">Money in</option>
                            </Select>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Input
                            value={row.amount}
                            inputMode="decimal"
                            disabled={readOnly}
                            onChange={(event) => onUpdateRow(row.id, { amount: event.target.value })}
                            className="h-9 px-2 text-xs tnum"
                          />
                          <p className="mt-1 text-[0.62rem] text-ink-muted/70 tnum">
                            {row.type === 'expense' || row.type === 'fee' || (row.type === 'transfer' && row.direction === 'debit')
                              ? '−'
                              : '+'}
                            {formatMoney(positiveMinor(row.amount) ?? 0, { decimals: 2 })}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Select
                            value={row.categoryId}
                            disabled={readOnly}
                            onChange={(event) => onUpdateRow(row.id, { categoryId: event.target.value })}
                            className="h-9 px-2 text-xs"
                          >
                            <option value="">No category</option>
                            {options.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Badge tone={rowStatusTone[row.status] ?? 'neutral'}>
                            {row.status === 'ready'
                              ? 'New'
                              : row.status === 'duplicate'
                                ? 'Duplicate'
                                : row.status === 'imported'
                                  ? 'Imported'
                                  : row.status === 'ignored'
                                    ? 'Skipped'
                                    : row.status}
                          </Badge>
                          {row.balanceMinor !== null ? (
                            <p className="mt-1 text-[0.62rem] text-ink-muted/70 tnum">
                              Bal {formatMoney(row.balanceMinor)}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                </table>
              )}
            </div>

            {duplicateRows.length > 0 ? (
              <details className="mt-4 rounded-xl border border-ochre/25 bg-ochre/[0.04] p-4">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 text-sm font-medium text-ink">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="size-4 text-ochre" />
                    {duplicateRows.length} duplicate {duplicateRows.length === 1 ? 'row' : 'rows'} — not included
                  </span>
                  <Badge tone="ochre">Already imported</Badge>
                </summary>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                  These rows match a transaction already in your ledger or another statement. They stay here for
                  reference and will not be added again.
                </p>
                <ul className="mt-3 divide-y divide-ochre/15 border-t border-ochre/15">
                  {duplicateRows.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-xs">
                      <span className="w-20 shrink-0 text-ink-muted tnum">
                        {row.occurredOn ? formatDate(row.occurredOn, 'd MMM') : '—'}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{row.description || 'No description'}</span>
                      <span className="font-medium text-ink tnum">
                        {formatMoney(positiveMinor(row.amount) ?? 0, { decimals: 2 })}
                      </span>
                      <span className="w-full text-[0.68rem] text-ink-muted">
                        {row.error ?? 'Matched an existing transaction.'}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            {skippedRows.length > 0 ? (
              <details className="mt-3 rounded-xl border border-line/70 bg-surface-muted/40 p-4">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 text-sm font-medium text-ink">
                  <span>
                    {skippedRows.length} skipped {skippedRows.length === 1 ? 'row' : 'rows'}
                  </span>
                  <Badge tone="neutral">Not imported</Badge>
                </summary>
                <ul className="mt-3 divide-y divide-line/60 border-t border-line/60">
                  {skippedRows.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-xs">
                      <span className="w-20 shrink-0 text-ink-muted tnum">
                        {row.occurredOn ? formatDate(row.occurredOn, 'd MMM') : '—'}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{row.description || 'No description'}</span>
                      <span className="font-medium text-ink tnum">
                        {formatMoney(positiveMinor(row.amount) ?? 0, { decimals: 2 })}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
              <p className="text-xs text-ink-muted">
                {isImported
                  ? 'Imported transactions are already in your ledger.'
                  : 'Amounts are treated as positive. Type sets whether a row is money in or out.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={onBack} disabled={isCommitting}>
                  {isImported ? 'Done' : 'Back to imports'}
                </Button>
                {!isReviewing ? <Button onClick={onBack}>Import another statement</Button> : null}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function toDraftRows(rows: ImportRow[]): DraftRow[] {
  return rows.map((row) => {
    const suggested = row.suggested_type
    const type = typeOptions.some((option) => option.value === suggested)
      ? suggested
      : (row.amount_minor ?? 0) >= 0
        ? 'income'
        : 'expense'
    const direction: 'credit' | 'debit' =
      type === 'income' || type === 'interest'
        ? 'credit'
        : type === 'expense' || type === 'fee'
          ? 'debit'
          : (row.amount_minor ?? 0) >= 0
            ? 'credit'
            : 'debit'

    return {
      id: row.id,
      occurredOn: row.occurred_on ?? '',
      description: row.description ?? '',
      amount: randInputValue(Math.abs(row.amount_minor ?? 0)),
      type,
      direction,
      categoryId: row.suggested_category_id ? String(row.suggested_category_id) : '',
      status: row.status,
      error: row.error,
      balanceMinor: row.balance_minor,
      included: row.status === 'ready',
    }
  })
}

function categoriesFor(categories: Category[], type: string): Array<{ id: number; label: string }> {
  const wanted = type === 'income' || type === 'interest' ? 'income' : type === 'transfer' ? 'transfer' : 'expense'
  const roots = categories.filter((category) => category.type === wanted)

  function flatten(items: Category[], parent?: string): Array<{ id: number; label: string }> {
    return items.flatMap((category) => {
      const label = parent ? `${parent} › ${category.name}` : category.name

      return [{ id: category.id, label }, ...flatten(category.children ?? [], label)]
    })
  }

  return flatten(roots)
}

function positiveMinor(value: string): number | null {
  const minor = parseRandInput(value)

  return minor !== null && minor > 0 ? minor : null
}

function rowIssue(row: DraftRow): string | null {
  if (!row.occurredOn) return 'Add a date'
  if (!row.description.trim()) return 'Add a description'
  if (positiveMinor(row.amount) === null) return 'Add an amount greater than zero'

  return null
}
