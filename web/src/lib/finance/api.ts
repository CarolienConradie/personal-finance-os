export type Money = number

export interface Period {
  from: string
  to: string
  label: string
}

export interface Payday {
  next_date: string
  days_until: number
  nominal_date: string
  adjusted: boolean
  reason: 'weekend' | 'public_holiday' | null
}

export interface Kpis {
  bank_balance_minor: Money
  liquid_minor: Money
  cash_minor: Money
  savings_minor: Money
  investments_minor: Money
  /** Assets of the accounts that count towards net worth. */
  total_assets_minor: Money
  credit_card_outstanding_minor: Money
  /** Amount your cards are in credit by (you paid more than you owed). Always >= 0. */
  credit_card_credit_minor: Money
  /** Owed on the cards and loans that count towards net worth. */
  total_liabilities_minor: Money
  /** Owed on every card and loan, whether or not it counts towards net worth. */
  owed_minor: Money
  net_worth_minor: Money
  income_expected_minor: Money
  income_received_minor: Money
  /** Spending this month plus payments to accounts the app does not track, whether budgeted or not. */
  expenses_minor: Money
  committed_upcoming_minor: Money
  budget_remaining_minor: Money | null
  budget_available_minor: Money | null
  /** Spendable now: liquid less what is owed on cards and loans. */
  discretionary_minor: Money
  /** Days left in the month, counting today. */
  budget_days_left: number
  inferred_upcoming_minor: Money
  savings_rate: number | null
  projected_30d_main_minor: Money | null
  projected_30d_liquid_minor: Money | null
}

export interface BudgetLine {
  id: number
  category_id: number
  category: string
  slug: string
  type: string
  group: string
  color: string
  planned_minor: Money
  actual_minor: Money
  remaining_minor: Money
  percent: number
  prior_month_planned_minor: Money | null
  prior_month_spent_minor: Money | null
  prior_month_variance_minor: Money | null
  /** Which month's plan last month ran on (YYYY-MM); null when none was set by then. */
  prior_month_plan_from: string | null
}

export interface BudgetUsageMonth {
  month: string
  label: string
  /** null for a month that ran before any plan was saved. */
  planned_minor: Money | null
  actual_minor: Money
  used_percent: number
  is_current: boolean
  /** Which month's plan this is measured against (YYYY-MM); null when none was set yet. */
  plan_from_month: string | null
}

export interface BudgetSummary {
  id: number
  name: string
  period_start: string
  period_end: string
  /**
   * The month ('yyyy-MM') whose plan this month is running on when it has none of its
   * own yet; null when the plan was saved for this month.
   */
  plan_from: string | null
  planned_minor: Money
  actual_minor: Money
  remaining_minor: Money
  committed_minor: Money
  remaining_after_committed_minor: Money
  unbudgeted_minor: Money
  lines: BudgetLine[]
}


export interface BudgetSuggestionCategory {
  category_id: number
  name: string
  slug: string
  color: string
  group: string
  average_minor: Money
  suggested_minor: Money
}

export interface BudgetSuggestionGroup {
  id: string
  label: string
  categories: BudgetSuggestionCategory[]
  total_minor: Money
}

export interface BudgetSuggestion {
  period_start: string
  period_end: string
  basis_from: string
  basis_to: string
  basis_label: string
  months: string[]
  buffer_percent: number
  income_minor: Money
  savings_goal_minor: Money
  savings_goal_is_custom: boolean
  available_minor: Money
  suggested_total_minor: Money
  categories: BudgetSuggestionCategory[]
  groups: BudgetSuggestionGroup[]
}

export interface UncategorisedMerchant {
  key: string
  sample: string
  count: number
  total_minor: Money
  last_date: string
  dismissed: boolean
}

export interface MerchantPaginationMeta {
  total: number
  active_total: number
  dismissed_total: number
  per_page: number
  current_page: number
  last_page: number
}

export interface BudgetLineInput {
  category_id: number
  planned_minor: Money
}

export interface SaveBudgetPayload {
  period_start: string
  name?: string
  notes?: string | null
  lines: BudgetLineInput[]
}

export interface IncomeVsExpensesPoint {
  month: string
  label: string
  income_minor: Money
  expenses_minor: Money
}

export interface SpendingCategory {
  category_id: number
  name: string
  color: string
  amount_minor: Money
}

export interface NetWorthPoint {
  month: string
  label: string
  date: string
  net_worth_minor: Money
  assets_minor: Money
  liabilities_minor: Money
  savings_minor: Money
  investments_minor: Money
}

export interface SavingsGrowthPoint {
  month: string
  label: string
  savings_minor: Money
  investments_minor: Money
  total_minor: Money
}

export interface UpcomingPayment {
  date: string
  days_until: number
  title: string
  kind: string
  direction: 'in' | 'out'
  amount_minor: Money
  account: string
  category: string | null
  category_color: string | null
  status: string
  confirmed: boolean
  /** The day an overdue payment was due. Its `date` is today. */
  due_on: string | null
}

export interface AccountSummary {
  id: number
  name: string
  type: string
  type_label: string
  subtype: string | null
  institution: string | null
  currency: string
  is_reserved: boolean
  balance_minor: Money
  outstanding_minor: Money
  available_credit_minor: Money | null
  credit_limit_minor: Money | null
  color: string | null
  savings_product: string | null
}

export interface TfsaSummary {
  tax_year: string
  tax_year_starts_on: string
  tax_year_ends_on: string
  annual_contributions_minor: Money
  annual_limit_minor: Money
  annual_remaining_minor: Money
  lifetime_contributions_minor: Money
  lifetime_limit_minor: Money
  lifetime_remaining_minor: Money
}

export type AlertSeverity = 'info' | 'warning' | 'danger'

export interface DashboardAlert {
  type: string
  severity: AlertSeverity
  date: string
  message: string
}

export interface DashboardData {
  as_of: string
  currency: string
  locale: string
  demo_mode: boolean
  period: Period
  payday: Payday
  kpis: Kpis
  budget: BudgetSummary | null
  charts: {
    income_vs_expenses: IncomeVsExpensesPoint[]
    spending_by_category: SpendingCategory[]
    net_worth: NetWorthPoint[]
    savings_growth: SavingsGrowthPoint[]
    budget_vs_actual: BudgetLine[]
  }
  upcoming: UpcomingPayment[]
  accounts: AccountSummary[]
  tfsa: TfsaSummary | null
  alerts: DashboardAlert[]
}

export interface ForecastDay {
  date: string
  label: string
  main_balance_minor: Money
  cash_balance_minor: Money
  liquid_balance_minor: Money
  inflow_minor: Money
  outflow_minor: Money
  events_count: number
}

export interface ForecastEvent {
  date: string
  title: string
  kind: string
  reference_id: number | string
  amount_minor: Money
  account_id: number | null
  account_name: string
  to_account_id: number | null
  to_account_name: string | null
  category: string | null
  category_color: string | null
  category_slug?: string | null
  status: string
  confirmed: boolean
  cadence_label?: string
  pattern_key?: string
  payment_strategy?: 'minimum' | 'statement' | 'full_balance' | 'median'
  /** The transaction you entered for a later date that this is, or the one that already paid it. */
  transaction_id?: number
  /** The transaction that paid it on its day or after, when that is what it was. */
  paid_by?: number
  /** True when that transaction is left out of the budget. */
  exclude_from_budget?: boolean
  /** The day an overdue payment was due. Its `date` is today, when the forecast takes it off. */
  due_on?: string
  /** For a card payment: every transaction that has gone towards it, and how much they were to pay. */
  paid_so_far?: {
    title: string
    due_on: string
    asked_minor: Money
    transactions: Array<{ id: number; amount_minor: Money }>
  }
}

export interface ForecastData {
  from: string
  to: string
  currency: string
  starting_main_minor: Money
  ending_main_minor: Money | null
  minimum_main_minor: Money | null
  minimum_date: string | null
  projected_inflows_minor: Money
  projected_outflows_minor: Money
  committed_outflows_minor: Money
  inferred_outflows_minor: Money
  expected_income_minor: Money
  shortfall: { date: string; balance_minor: Money } | null
  alerts: DashboardAlert[]
  daily: ForecastDay[]
  events: ForecastEvent[]
  /**
   * Left out of `events` because they are paid: bills paid before they were due, and card
   * payments. `transaction_id` is the payment. Some are due up to a week outside the range.
   */
  already_paid: ForecastEvent[]
}

export interface ReconciliationItem {
  date: string
  label: string
  kind: string
  reference_id: string
  /** Null for a card or bond payment that nothing was expected for. */
  forecast_minor: Money | null
  actual_minor: Money | null
  variance_minor: Money | null
  /** `settled` = paid, with either the bank line or the expected payment missing to compare. */
  status: 'matched' | 'pending' | 'missed' | 'settled'
  outlier: boolean
  account_name: string | null
  actual_description: string | null
}

export interface ReconciliationData {
  from: string
  to: string
  currency: string
  summary: {
    forecast_events: number
    matched_events: number
    pending_events: number
    missed_events: number
    settled_events: number
    outliers: number
    /** These three cover matched and missed payments only. */
    forecast_outflow_minor: Money
    actual_outflow_minor: Money
    variance_minor: Money
    variable_spend_buffer_minor: Money
    /** Spending that was never a bill or a regular payment. It is not in `items`. */
    everyday_spend_minor: Money
    everyday_spend_count: number
  }
  items: ReconciliationItem[]
}

export type TransactionType = 'income' | 'expense' | 'transfer' | 'interest' | 'fee' | 'growth'

/**
 * Can this transaction be left out of the budget?
 *
 * Only the outgoing leg of a transfer between your own accounts. A transfer is stored
 * as two rows — minus on the account the money leaves, plus on the one it lands in —
 * and only the minus leg is ever counted as budget spend, so flagging the plus leg
 * would do nothing. Real spending is never eligible: it always belongs to an envelope.
 */
export function canLeaveOutOfBudget(transaction: Pick<Transaction, 'type' | 'amount_minor'>): boolean {
  return transaction.type === 'transfer' && transaction.amount_minor < 0
}

export interface TransactionAccount {
  id: number
  name: string
  type: string
}

export interface TransactionCategory {
  id: number
  name: string
  slug: string
  color: string
  type: string
}

export interface Transaction {
  id: number
  account_id: number
  occurred_on: string
  description: string
  original_description: string | null
  reference: string | null
  amount_minor: Money
  currency: string
  direction: 'credit' | 'debit'
  type: TransactionType
  type_label: string
  status: string
  source: string
  is_reconciled: boolean
  /** When true this transaction is left out of budget envelopes (but still counts in reports and balances). */
  exclude_from_budget: boolean
  notes: string | null
  transfer_id: number | null
  account?: TransactionAccount
  category: TransactionCategory | null
  created_at: string | null
}

export interface PaginationMeta {
  current_page: number
  from: number | null
  last_page: number
  per_page: number
  to: number | null
  total: number
}

export interface PaginationLinks {
  first: string | null
  last: string | null
  prev: string | null
  next: string | null
}

export interface TransactionsResponse {
  data: Transaction[]
  links: PaginationLinks
  meta: PaginationMeta
  summary: {
    income_minor: Money
    expenses_minor: Money
    net_minor: Money
  }
}

export interface SavingsDetail {
  product_type: string
  product_type_label: string
  interest_rate_bps: number
  notice_days: number | null
  maturity_date: string | null
  contribution_target_minor: Money | null
}

export interface CreditCardDetail {
  credit_limit_minor: Money
  statement_balance_minor: Money
  minimum_payment_minor: Money
  statement_day: number
  payment_due_day: number
  next_statement_date: string | null
  next_payment_due_date: string | null
  interest_rate_bps: number
  payment_strategy: 'minimum' | 'statement' | 'full_balance'
  payment_strategy_label: string
  payment_account_id: number | null
  outstanding_minor: Money
  available_credit_minor: Money
}

export interface Account {
  id: number
  name: string
  type: string
  type_label: string
  subtype: string | null
  institution: string | null
  account_number_last4: string | null
  currency: string
  opening_balance_minor: Money
  balance_minor: Money
  opening_date: string | null
  is_active: boolean
  include_in_net_worth: boolean
  is_reserved: boolean
  sort_order: number
  notes: string | null
  color: string | null
  savings_detail: SavingsDetail | null
  credit_card_detail: CreditCardDetail | null
  created_at: string | null
}

export interface Category {
  id: number
  parent_id: number | null
  name: string
  slug: string
  type: string
  icon: string
  color: string
  is_system: boolean
  is_active: boolean
  sort_order: number
  children?: Category[]
}

export interface Occurrence {
  id: number
  expected_date?: string
  expected_amount_minor?: Money
  actual_date?: string | null
  actual_amount_minor?: Money | null
  due_date?: string
  amount_minor?: Money
  status: string
  transaction_id?: number | null
  paid_at?: string | null
}

export interface IncomeSource {
  id: number
  name: string
  kind: string
  kind_label: string
  gross_amount_minor: Money | null
  net_amount_minor: Money
  currency: string
  frequency: string
  expected_day: number | null
  next_expected_date: string | null
  start_date: string | null
  end_date: string | null
  is_active: boolean
  notes: string | null
  account: { id: number; name: string } | null
  category: { id: number; name: string } | null
  occurrences: Occurrence[]
}

export interface RecurringPayment {
  id: number
  name: string
  kind: string
  kind_label: string
  amount_minor: Money
  currency: string
  frequency: string
  frequency_label: string
  interval_count: number
  interval_days: number | null
  account_id: number | null
  category_id: number | null
  transfer_to_account_id: number | null
  day_of_month: number | null
  start_date: string | null
  end_date: string | null
  next_due_date: string | null
  is_active: boolean
  is_transfer: boolean
  beneficiary_name: string | null
  notes: string | null
  account: { id: number; name: string } | null
  transfer_to_account: { id: number; name: string } | null
  category: { id: number; name: string; color: string } | null
  occurrences: Occurrence[]
}

export interface Commitment {
  id: number
  description: string
  amount_minor: Money
  currency: string
  due_date: string
  status: string
  recurrence: string | null
  reminder_days_before: number | null
  account_id: number | null
  category_id: number | null
  transfer_to_account_id: number | null
  paid_at: string | null
  is_transfer: boolean
  notes: string | null
  account: { id: number; name: string } | null
  category: { id: number; name: string; color: string } | null
}

export interface RecurringObligationPayload {
  name: string
  beneficiary_name?: string | null
  amount_minor: number
  account_id: number
  category_id?: number | null
  transfer_to_account_id?: number | null
  frequency: 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'annually' | 'custom'
  interval_count?: number
  interval_days?: number | null
  day_of_month?: number | null
  start_date: string
  end_date?: string | null
  is_active?: boolean
  kind?: 'housing' | 'debit_order' | 'insurance' | 'subscription' | 'medical' | 'transport' | 'lifestyle' | 'other'
  notes?: string | null
}

export interface CommitmentPayload {
  description: string
  amount_minor: number
  account_id: number
  category_id?: number | null
  transfer_to_account_id?: number | null
  due_date: string
  status?: 'unpaid' | 'paid' | 'cancelled'
  notes?: string | null
}

export interface Goal {
  id: number
  name: string
  target_minor: Money
  current_minor: Money
  account_balance_minor: Money | null
  remaining_minor: Money
  target_date: string | null
  monthly_contribution_minor: Money
  required_monthly_minor: Money
  priority: number
  status: string
  progress_percent: number
  projected_completion_date: string | null
  on_track: boolean
  notes: string | null
  account: { id: number; name: string } | null
  category: { id: number; name: string; color: string } | null
}

export interface GoalPayload {
  name: string
  account_id?: number | null
  category_id?: number | null
  target_minor: number
  current_minor?: number
  target_date?: string | null
  monthly_contribution_minor?: number
  priority?: number
  status?: 'active' | 'completed' | 'paused'
  sort_order?: number
  notes?: string | null
}

export interface TaxYearInfo {
  label: string
  starts_on: string
  ends_on: string
  tfsa_annual_limit_minor: Money
  tfsa_annual_contributions_minor: Money
  tfsa_annual_remaining_minor: Money
  tfsa_lifetime_limit_minor: Money
  tfsa_lifetime_contributions_minor: Money
  tfsa_lifetime_remaining_minor: Money
}

export interface SavingsAccount {
  id: number
  name: string
  type: string
  institution: string | null
  currency: string
  balance_minor: Money
  color: string | null
  product_type: string
  product_type_label: string
  interest_rate_bps: number
  notice_days: number | null
  maturity_date: string | null
  contribution_target_minor: Money | null
  tax_year_contributions_minor: Money
  tax_year_withdrawals_minor: Money
  tax_year_interest_minor: Money
}

export interface SavingsData {
  accounts: SavingsAccount[]
  tax_year: TaxYearInfo | null
}

export interface CreditCardData {
  account: Account
  outstanding_minor: Money
  available_credit_minor: Money
  /** Amount the card is in credit by (paid beyond the balance). Always >= 0. */
  credit_balance_minor: Money
  utilisation_percent: number | null
  next_payment_due_date: string | null
  recent_transactions: Transaction[]
}

export interface Reminder {
  id: number | string
  title: string
  body: string | null
  due_at: string
  channel: string
  status: string
  read_at: string | null
  remindable_type: string | null
  remindable_id: number | null
}

export interface CreditScoreBand {
  key: string
  label: string
  min: number
  max: number
  tone: string
}

export interface CreditScore {
  id: number
  score: number
  bureau: string
  band: string
  band_label: string
  recorded_on: string
  source: string
  notes: string | null
  factors: string[] | null
  created_at: string | null
}

export interface CreditScoresData {
  latest: CreditScore | null
  previous: CreditScore | null
  change: number | null
  average: number | null
  scale: { min: number; max: number }
  bands: CreditScoreBand[]
  history: CreditScore[]
}

export interface PayslipDeduction {
  label: string
  amount_minor: Money
}

export interface Payslip {
  id: number
  original_filename: string
  mime_type: string | null
  size_bytes: number
  employer: string | null
  period_start: string | null
  period_end: string | null
  pay_date: string | null
  gross_minor: Money | null
  net_minor: Money | null
  paye_minor: Money | null
  uif_minor: Money | null
  deductions_minor: Money | null
  /** Each deduction listed on the payslip; empty when its layout has no list to read. */
  deductions: PayslipDeduction[]
  parse_status: string
  warnings: string[]
  text_preview: string | null
  income_source_id: number | null
  income_source: { id: number; name: string; net_amount_minor: Money } | null
  created_at: string | null
}

export interface PayslipData {
  payslips: Payslip[]
  summary: {
    count: number
    latest_net_minor: Money | null
    latest_gross_minor: Money | null
    latest_pay_date: string | null
    tax_year_net_minor: Money
    tax_year_paye_minor: Money
    tax_year_uif_minor: Money
    tax_year_label: string | null
  }
}

export interface ImportRow {
  id: number
  row_number: number
  occurred_on: string | null
  description: string | null
  amount_minor: number | null
  balance_minor: number | null
  reference: string | null
  status: 'pending' | 'ready' | 'duplicate' | 'invalid' | 'imported' | 'ignored'
  suggested_type: string
  suggested_category_id: number | null
  error: string | null
  transaction_id: number | null
}

export interface ImportBatch {
  id: number
  original_filename: string
  format: string
  parser: string | null
  status: 'uploaded' | 'parsing' | 'review' | 'imported' | 'failed' | 'cancelled'
  statement_from: string | null
  statement_to: string | null
  rows_total: number
  rows_count?: number
  rows_imported: number
  duplicates_detected: number
  duplicates_skipped: number
  error_count: number
  errors: string[]
  warnings: string[]
  text_preview: string | null
  imported_at: string | null
  created_at: string | null
  account: { id: number; name: string; institution: string | null; currency: string } | null
  rows?: ImportRow[]
}

export interface CommitImportRow {
  id: number
  occurred_on: string
  description: string
  reference?: string | null
  amount_minor: number
  type: string
  direction: 'credit' | 'debit'
  category_id?: number | null
}

export interface CreateAccountPayload {
  name: string
  type: string
  subtype?: string | null
  institution?: string | null
  account_number_last4?: string | null
  currency?: string
  opening_balance_minor: number
  opening_date?: string | null
  color?: string | null
  credit_limit_minor?: number | null
  statement_day?: number | null
  payment_due_day?: number | null
  savings_product_type?: string | null
  savings_interest_rate_bps?: number | null
}

export interface CreateTransactionPayload {
  account_id: number
  category_id?: number | null
  occurred_on: string
  description: string
  reference?: string | null
  notes?: string | null
  amount_minor: number
  type: string
}

export interface ApplyPayslipPayload {
  name?: string | null
  employer?: string | null
  kind?: string
  net_minor: number
  gross_minor?: number | null
  paye_minor?: number | null
  uif_minor?: number | null
  deductions_minor?: number | null
  pay_date: string
  period_start?: string | null
  period_end?: string | null
  account_id?: number | null
  category_id?: number | null
  /** Update this income instead of creating another one. */
  income_source_id?: number | null
}

export interface SettingsData {
  currency: string
  locale: string
  timezone: string
  financial_year_start_month: number
  tax_year_start_month: number
  payday_day: number
  week_starts_on: number
  savings_goal_minor: Money | null
  demo_mode: boolean
  notification_preferences: Record<string, boolean>
  tax_year: {
    label: string
    starts_on: string
    ends_on: string
    tfsa_annual_limit_minor: Money
    tfsa_lifetime_limit_minor: Money
  } | null
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// An array value repeats its key once per item (`account_id=1&account_id=2`).
function queryString(params: Record<string, string | number | boolean | number[] | undefined>) {
  const search = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, String(item))
      continue
    }
    search.set(key, String(value))
  }

  const string = search.toString()

  return string ? `?${string}` : ''
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!response.ok) {
    const message = await response.text()
    throw new ApiError(message || response.statusText, response.status)
  }

  if (response.status === 204) {
    return undefined as T
  }

  const body = await response.text()
  return (body ? JSON.parse(body) : undefined) as T
}

export interface TransactionFilters {
  page?: number
  per_page?: number
  search?: string
  type?: string
  /** Sent as a repeated account_id parameter. Empty or missing means every account. */
  account_ids?: number[]
  category_id?: number
  from?: string
  to?: string
}

export const api = {
  dashboard: (asOf?: string) =>
    request<{ data: DashboardData }>(`/dashboard${queryString({ as_of: asOf })}`),

  forecast: (from: string, to: string) =>
    request<{ data: ForecastData }>(`/cashflow/forecast${queryString({ from, to })}`),

  reconciliation: () => request<{ data: ReconciliationData }>('/cashflow/reconciliation'),

  dismissedCashFlowEvents: () => request<{ data: string[] }>('/cashflow/dismissed-events'),

  dismissCashFlowEvent: (pattern: string) =>
    request<{ data: { pattern: string } }>('/cashflow/dismissed-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pattern }),
    }),

  restoreCashFlowEvent: (pattern: string) =>
    request<{ data: { pattern: string } }>(`/cashflow/dismissed-events/${encodeURIComponent(pattern)}`, {
      method: 'DELETE',
    }),

  transactions: ({ account_ids, ...filters }: TransactionFilters = {}) =>
    request<TransactionsResponse>(`/transactions${queryString({ ...filters, account_id: account_ids })}`),

  accounts: () => request<{ data: Account[] }>('/accounts'),
  /** Closed accounts too, for views of past transactions. */
  allAccounts: () => request<{ data: Account[] }>('/accounts?active_only=false'),
  account: (id: number) => request<{ data: Account }>(`/accounts/${id}`),
  updateAccount: (
    id: number,
    payload: {
      name?: string
      institution?: string | null
      account_number_last4?: string | null
      color?: string | null
      is_active?: boolean
      include_in_net_worth?: boolean
      is_reserved?: boolean
      set_balance_minor?: number
      savings_product_type?: string | null
      savings_interest_rate_bps?: number | null
      credit_limit_minor?: number | null
      statement_balance_minor?: number | null
      minimum_payment_minor?: number | null
      statement_day?: number | null
      payment_due_day?: number | null
      next_statement_date?: string | null
      next_payment_due_date?: string | null
      interest_rate_bps?: number | null
      payment_strategy?: 'minimum' | 'statement' | 'full_balance'
      payment_account_id?: number | null
    },
  ) =>
    request<{ data: Account }>(`/accounts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),


  createAccount: (payload: CreateAccountPayload) =>
    request<{ data: Account }>('/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteAccount: (id: number) =>
    request<void>(`/accounts/${id}`, {
      method: 'DELETE',
    }),
  createTransaction: (payload: CreateTransactionPayload) =>
    request<{ data: Transaction }>('/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateTransactionCategory: (
    id: number,
    payload: { category_id: number; apply_future?: boolean; apply_existing?: boolean },
  ) =>
    request<{ data: Transaction }>(`/transactions/${id}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateTransaction: (id: number, payload: { exclude_from_budget?: boolean }) =>
    request<{ data: Transaction }>(`/transactions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  resetWorkspace: () =>
    request<{ message: string; data: { demo_mode: boolean; onboarding_completed: boolean } }>('/workspace/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'RESET' }),
    }),
  creditScores: () => request<{ data: CreditScoresData }>('/credit-scores'),
  storeCreditScore: (payload: { score: number; recorded_on: string; notes?: string | null }) =>
    request<{ data: CreditScore }>('/credit-scores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteCreditScore: (id: number) => request<void>(`/credit-scores/${id}`, { method: 'DELETE' }),
  payslips: () => request<{ data: PayslipData }>('/payslips'),
  uploadPayslip: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<{ data: Payslip }>('/payslips', { method: 'POST', body: form })
  },
  applyPayslip: (id: number, payload: ApplyPayslipPayload) =>
    request<{ data: Payslip }>(`/payslips/${id}/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  reparsePayslip: (id: number) => request<{ data: Payslip }>(`/payslips/${id}`, { method: 'POST' }),
  deletePayslip: (id: number) => request<void>(`/payslips/${id}`, { method: 'DELETE' }),
  categories: () => request<{ data: Category[] }>('/categories'),
  uncategorisedMerchants: (params: {
    page?: number
    per_page?: number
    status?: 'active' | 'dismissed'
  } = {}) =>
    request<{ data: UncategorisedMerchant[]; meta: MerchantPaginationMeta }>(
      `/categories/uncategorised${queryString(params)}`,
    ),
  saveMerchantRule: (payload: {
    pattern: string
    category_id: number
    account_id?: number | null
    apply_existing?: boolean
  }) =>
    request<{ data: { id: number; pattern: string; category_id: number; updated_transactions: number } }>(
      '/categories/merchant-rules',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),
  dismissMerchant: (pattern: string) =>
    request<{ data: { pattern: string } }>('/categories/dismissed-merchants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pattern }),
    }),
  restoreMerchant: (pattern: string) =>
    request<{ data: { pattern: string } }>(`/categories/dismissed-merchants/${encodeURIComponent(pattern)}`, {
      method: 'DELETE',
    }),
  incomeSources: () => request<{ data: IncomeSource[]; summary: { expected_monthly_minor: Money } }>('/income-sources'),

  updateIncomeSource: (
    id: number,
    payload: {
      name?: string
      net_amount_minor?: number
      expected_day?: number
      account_id?: number | null
      is_active?: boolean
    },
  ) =>
    request<{ data: IncomeSource }>(`/income-sources/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteIncomeSource: (id: number) =>
    request<void>(`/income-sources/${id}`, { method: 'DELETE' }),
  updateIncomeOccurrence: (id: number, payload: { expected_date?: string; expected_amount_minor?: number; status?: 'expected' | 'received' | 'skipped' }) =>
    request<{ data: Occurrence & { income_source_id: number } }>(`/income-occurrences/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteIncomeOccurrence: (id: number) =>
    request<{ data: { deleted: boolean } }>(`/income-occurrences/${id}`, { method: 'DELETE' }),
  updateRecurringOccurrence: (
    id: number,
    payload: {
      due_date?: string
      amount_minor?: number
      status?: 'scheduled' | 'paid' | 'skipped'
      notes?: string | null
      transaction_id?: number | null
    },
  ) =>
    request<{ data: { id: number; recurring_payment_id: number; due_date: string; amount_minor: Money; status: string; paid_at: string | null; transaction_id: number | null; notes: string | null } }>(
      `/recurring-occurrences/${id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),
  deleteRecurringOccurrence: (id: number) =>
    request<{ data: { deleted: boolean } }>(`/recurring-occurrences/${id}`, { method: 'DELETE' }),
  recurringPayments: () =>
    request<{
      data: RecurringPayment[]
      summary: {
        count: number
        monthly_equivalent_minor: Money
        monthly_expenses_minor: Money
        monthly_transfers_minor: Money
      }
    }>('/recurring-payments'),
  createRecurringTransfer: (payload: RecurringObligationPayload) =>
    request<{ data: RecurringPayment }>('/recurring-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  createRecurringPayment: (payload: RecurringObligationPayload) =>
    request<{ data: RecurringPayment }>('/recurring-payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateRecurringPayment: (id: number, payload: Partial<RecurringObligationPayload>) =>
    request<{ data: RecurringPayment }>(`/recurring-payments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteRecurringPayment: (id: number) =>
    request(`/recurring-payments/${id}`, { method: 'DELETE' }),
  commitments: (status: 'all' | 'unpaid' = 'unpaid') =>
    request<{
      data: Commitment[]
      summary: { unpaid_count: number; unpaid_minor: Money; overdue_count: number }
    }>(`/commitments${queryString({ status })}`),
  createCommitment: (payload: CommitmentPayload) =>
    request<{ data: Commitment }>('/commitments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateCommitment: (id: number, payload: Partial<CommitmentPayload>) =>
    request<{ data: Commitment }>(`/commitments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteCommitment: (id: number) =>
    request(`/commitments/${id}`, { method: 'DELETE' }),
  goals: () => request<{ data: Goal[] }>('/goals'),
  createGoal: (payload: GoalPayload) =>
    request<{ data: Goal }>('/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateGoal: (id: number, payload: Partial<GoalPayload>) =>
    request<{ data: Goal }>(`/goals/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteGoal: (id: number) => request<void>(`/goals/${id}`, { method: 'DELETE' }),
  imports: () =>
    request<{ data: ImportBatch[]; links: PaginationLinks; meta: PaginationMeta }>('/imports'),
  importBatch: (id: number) => request<{ data: ImportBatch }>(`/imports/${id}`),
  uploadStatement: (accountId: number, file: File) => {
    const form = new FormData()
    form.append('account_id', String(accountId))
    form.append('file', file)
    return request<{ data: ImportBatch }>('/imports', { method: 'POST', body: form })
  },
  commitImport: (id: number, rows: CommitImportRow[]) =>
    request<{ data: ImportBatch }>(`/imports/${id}/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows }),
    }),
  deleteImport: (id: number) => request<void>(`/imports/${id}`, { method: 'DELETE' }),
  budget: (asOf?: string) => request<{ data: BudgetSummary | null }>(`/budgets/current${queryString({ as_of: asOf })}`),
  budgetUsage: (asOf?: string) =>
    request<{ data: BudgetUsageMonth[] }>(`/budgets/usage${queryString({ as_of: asOf })}`),
  budgetSuggestion: (asOf?: string) =>
    request<{ data: BudgetSuggestion }>(`/budgets/suggest${queryString({ as_of: asOf })}`),
  saveBudget: (payload: SaveBudgetPayload) =>
    request<{ data: BudgetSummary }>('/budgets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  creditCards: () => request<{ data: CreditCardData[] }>('/credit-cards'),
  savings: () => request<{ data: SavingsData }>('/savings'),
  reminders: () => request<{ data: Reminder[]; meta: { pending_count: number } }>('/reminders'),
  settings: () => request<{ data: SettingsData }>('/settings'),
  updateSettings: (payload: { savings_goal_minor?: number | null }) =>
    request<{ data: { savings_goal_minor: number | null } }>('/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
}
