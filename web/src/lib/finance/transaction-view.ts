import { parseIdList } from '@/lib/finance/shared'

/** The filters on the Transactions page, as its URL holds them. */
export interface TransactionView {
  search: string
  type: string
  accountIds: number[]
}

export const transactionTypeOptions = [
  { value: '', label: 'All types' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
  { value: 'fee', label: 'Fees' },
  { value: 'interest', label: 'Interest' },
]

const knownTypes = new Set(transactionTypeOptions.map((option) => option.value))

/**
 * Reads `?search=…&type=…&account=1&account=2` from the page URL. A type the page
 * does not offer and account ids that do not parse are dropped, so a mistyped link
 * still opens a working page.
 */
export function readTransactionView(params: Pick<URLSearchParams, 'get' | 'getAll'>): TransactionView {
  const type = params.get('type') ?? ''
  return {
    search: params.get('search') ?? '',
    type: knownTypes.has(type) ? type : '',
    accountIds: parseIdList(params.getAll('account')).sort((a, b) => a - b),
  }
}

/** The query string for a view, without the `?`. Filters that are not set are left out. */
export function transactionViewQuery(view: TransactionView): string {
  const params = new URLSearchParams()
  if (view.search) params.set('search', view.search)
  if (view.type) params.set('type', view.type)
  for (const id of view.accountIds) params.append('account', String(id))
  return params.toString()
}
