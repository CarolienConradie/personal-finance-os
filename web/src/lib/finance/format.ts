import { differenceInCalendarDays, format, parseISO } from 'date-fns'

const moneyFormatter = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const decimalFormatter = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function minorToRand(minor: number) {
  return minor / 100
}

export function formatMoney(minor: number, options: { decimals?: number } = {}) {
  const { decimals = 0 } = options
  return decimals > 0 ? decimalFormatter.format(minorToRand(minor)) : moneyFormatter.format(minorToRand(minor))
}

export function formatMoneyCompact(minor: number) {
  const rand = Math.abs(minorToRand(minor))
  const sign = minor < 0 ? '-' : ''

  if (rand >= 1_000_000) {
    return `${sign}R${(rand / 1_000_000).toFixed(rand >= 10_000_000 ? 0 : 1)}m`
  }

  if (rand >= 1_000) {
    return `${sign}R${Math.round(rand / 1_000)}k`
  }

  return `${sign}R${Math.round(rand)}`
}

export function formatRate(ratio: number, decimals = 0) {
  return `${(ratio * 100).toFixed(decimals)}%`
}

export function formatPercent(value: number, decimals = 0) {
  return `${value.toFixed(decimals)}%`
}

export function formatDate(iso: string, pattern = 'd MMM yyyy') {
  return format(parseISO(iso), pattern)
}

export function formatDateTime(iso: string) {
  return format(parseISO(iso), 'd MMM yyyy, HH:mm')
}

export function relativeDay(iso: string) {
  const days = differenceInCalendarDays(parseISO(iso), new Date())

  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days > 1) return `In ${days} days`
  return `${Math.abs(days)} days ago`
}

export function daysUntil(iso: string) {
  return differenceInCalendarDays(parseISO(iso), new Date())
}

export function titleCase(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

export function initials(value: string) {
  return value
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

// Accepts both "53,000.00" and the South African "53 000,00" (the way the app
// itself shows money, and what a phone's decimal keypad types in this region).
// A comma or dot followed by one or two digits at the end is the decimal mark;
// any other comma or dot groups thousands.
export function parseRandInput(value: string): number | null {
  const compact = value.replace(/[R\s]/gi, '')
  const match = /^(-?)([\d.,]+)$/.exec(compact)

  if (!match) return null

  const [, sign, digits] = match
  const decimal = /[.,](\d{1,2})$/.exec(digits)
  const whole = decimal ? digits.slice(0, decimal.index) : digits
  const groups = whole.split(/[.,]/)

  if (groups.some((group) => group === '')) return null
  if (groups.length > 1 && groups.slice(1).some((group) => group.length !== 3)) return null

  const cents = Number(groups.join('')) * 100 + Number((decimal?.[1] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null

  return sign ? -cents : cents
}

export function randInputValue(minor: number | null | undefined): string {
  return minor === null || minor === undefined ? '' : (minor / 100).toFixed(2)
}
