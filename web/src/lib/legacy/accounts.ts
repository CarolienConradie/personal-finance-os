import { prisma } from "@/lib/db";
import type { Account, CreditCardDetail, SavingsDetail } from "@/lib/legacy/api";
import {
  accountTypeLabel,
  balanceStatuses,
  metadataColor,
  paymentStrategyLabel,
  paymentStrategyValue,
  savingsProductLabel,
  toDateStringOrNull,
  toIsoStringOrNull,
  toMoney,
  toMoneyOrNull,
} from "@/lib/legacy/shared";

interface SavingsDetailRecord {
  productType: string;
  interestRateBps: number | null;
  noticeDays: number | null;
  maturityDate: Date | null;
  contributionTargetMinor: bigint | null;
}

interface CreditCardDetailRecord {
  creditLimitMinor: bigint;
  statementBalanceMinor: bigint;
  minimumPaymentMinor: bigint;
  statementDay: number | null;
  paymentDueDay: number | null;
  nextStatementDate: Date | null;
  nextPaymentDueDate: Date | null;
  interestRateBps: number | null;
  paymentStrategy: string;
  paymentAccountId: number | null;
}

export interface AccountRecord {
  id: number;
  name: string;
  type: string;
  subtype: string | null;
  institution: string | null;
  accountNumberLast4: string | null;
  currency: string;
  openingBalanceMinor: bigint;
  openingDate: Date | null;
  isActive: boolean;
  includeInNetWorth: boolean;
  isReserved: boolean;
  sortOrder: number;
  notes: string | null;
  metadata: unknown;
  createdAt: Date | null;
  savingsDetails: SavingsDetailRecord[];
  creditCardDetails: CreditCardDetailRecord[];
}

export async function accountBalances(
  accounts: Array<{ id: number; openingBalanceMinor: bigint }>,
  asOf?: Date,
): Promise<Map<number, bigint>> {
  const balances = new Map<number, bigint>();
  const ids = accounts.map((account) => account.id);

  for (const account of accounts) {
    balances.set(account.id, account.openingBalanceMinor);
  }

  if (ids.length === 0) return balances;

  const sums = await prisma.transaction.groupBy({
    by: ["accountId"],
    where: {
      deletedAt: null,
      accountId: { in: ids },
      status: { in: [...balanceStatuses] },
      ...(asOf ? { occurredOn: { lte: asOf } } : {}),
    },
    _sum: { amountMinor: true },
  });

  for (const row of sums) {
    const current = balances.get(row.accountId) ?? 0n;
    balances.set(row.accountId, current + (row._sum.amountMinor ?? 0n));
  }

  return balances;
}

export function mapSavingsDetail(detail: SavingsDetailRecord | undefined): SavingsDetail | null {
  if (!detail) return null;
  return {
    product_type: detail.productType,
    product_type_label: savingsProductLabel(detail.productType),
    interest_rate_bps: detail.interestRateBps ?? 0,
    notice_days: detail.noticeDays,
    maturity_date: toDateStringOrNull(detail.maturityDate),
    contribution_target_minor: toMoneyOrNull(detail.contributionTargetMinor),
  };
}

export function mapCreditCardDetail(
  detail: CreditCardDetailRecord | undefined,
  type: string,
  balance: bigint,
): CreditCardDetail | null {
  if (!detail) return null;
  const outstanding = type === "credit_card" && balance < 0n ? -balance : 0n;
  const limit = detail.creditLimitMinor;
  const available = type === "credit_card" && limit > outstanding ? limit - outstanding : 0n;

  return {
    credit_limit_minor: toMoney(limit),
    statement_balance_minor: toMoney(detail.statementBalanceMinor),
    minimum_payment_minor: toMoney(detail.minimumPaymentMinor),
    statement_day: detail.statementDay ?? 0,
    payment_due_day: detail.paymentDueDay ?? 0,
    next_statement_date: toDateStringOrNull(detail.nextStatementDate),
    next_payment_due_date: toDateStringOrNull(detail.nextPaymentDueDate),
    interest_rate_bps: detail.interestRateBps ?? 0,
    payment_strategy: paymentStrategyValue(detail.paymentStrategy),
    payment_strategy_label: paymentStrategyLabel(detail.paymentStrategy),
    payment_account_id: detail.paymentAccountId,
    outstanding_minor: toMoney(outstanding),
    available_credit_minor: toMoney(available),
  };
}

export function mapAccount(record: AccountRecord, balance: bigint): Account {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    type_label: accountTypeLabel(record.type),
    subtype: record.subtype,
    institution: record.institution,
    account_number_last4: record.accountNumberLast4,
    currency: record.currency,
    opening_balance_minor: toMoney(record.openingBalanceMinor),
    balance_minor: toMoney(balance),
    opening_date: toDateStringOrNull(record.openingDate),
    is_active: record.isActive,
    include_in_net_worth: record.includeInNetWorth,
    is_reserved: record.isReserved,
    sort_order: record.sortOrder,
    notes: record.notes,
    color: metadataColor(record.metadata),
    savings_detail: mapSavingsDetail(record.savingsDetails[0]),
    credit_card_detail: mapCreditCardDetail(record.creditCardDetails[0], record.type, balance),
    created_at: toIsoStringOrNull(record.createdAt),
  };
}

export async function getLegacyAccounts(options: { activeOnly: boolean; type: string | null }): Promise<Account[]> {
  const accounts = await prisma.account.findMany({
    where: {
      deletedAt: null,
      ...(options.activeOnly ? { isActive: true } : {}),
      ...(options.type ? { type: options.type } : {}),
    },
    include: { savingsDetails: true, creditCardDetails: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const balances = await accountBalances(accounts);

  return accounts.map((account) => mapAccount(account, balances.get(account.id) ?? 0n));
}

export async function getLegacyAccount(id: number): Promise<Account | null> {
  const account = await prisma.account.findFirst({
    where: { id, deletedAt: null },
    include: { savingsDetails: true, creditCardDetails: true },
  });

  if (!account) return null;

  const balances = await accountBalances([account]);

  return mapAccount(account, balances.get(account.id) ?? 0n);
}
