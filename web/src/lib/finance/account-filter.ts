import type { Account } from '@/lib/finance/api'

type FilterAccount = Pick<Account, 'id' | 'name' | 'is_active'>

/**
 * Picks the account, or unpicks it if it was picked. The ids stay in ascending
 * order, so the same accounts always make the same query.
 */
export function toggleAccountId(selected: number[], id: number): number[] {
  const next = selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]
  return next.sort((a, b) => a - b)
}

/** What the filter button says: every account, the one account picked, or how many. */
export function accountFilterLabel(selected: number[], accounts: Pick<Account, 'id' | 'name'>[]): string {
  if (selected.length === 0) return 'All accounts'
  if (selected.length === 1) {
    return accounts.find((account) => account.id === selected[0])?.name ?? '1 account'
  }
  return `${selected.length} accounts`
}

/** Open accounts first, then closed ones, each group in the order the API gave. */
export function filterAccountOrder<T extends FilterAccount>(accounts: T[]): T[] {
  return [...accounts].sort((a, b) => Number(b.is_active) - Number(a.is_active))
}
