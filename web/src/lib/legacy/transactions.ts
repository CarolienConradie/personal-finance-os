import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { Transaction, TransactionFilters, TransactionsResponse } from "@/lib/legacy/api";
import {
  paginate,
  paginationLinks,
  toDateString,
  toIsoStringOrNull,
  toMoney,
  transactionTypeLabel,
} from "@/lib/legacy/shared";

export interface TransactionRecord {
  id: number;
  accountId: number;
  occurredOn: Date;
  description: string;
  originalDescription: string | null;
  reference: string | null;
  amountMinor: bigint;
  currency: string;
  direction: string;
  type: string;
  status: string;
  source: string;
  isReconciled: boolean;
  excludeFromBudget: boolean;
  notes: string | null;
  transferId: number | null;
  createdAt: Date | null;
  account?: { id: number; name: string; type: string } | null;
  category?: { id: number; name: string; slug: string; color: string | null; type: string } | null;
}

export function mapTransaction(record: TransactionRecord): Transaction {
  const direction = record.direction === "credit" || record.direction === "debit"
    ? record.direction
    : record.amountMinor >= 0n
      ? "credit"
      : "debit";

  const transaction: Transaction = {
    id: record.id,
    account_id: record.accountId,
    occurred_on: toDateString(record.occurredOn),
    description: record.description,
    original_description: record.originalDescription,
    reference: record.reference,
    amount_minor: toMoney(record.amountMinor),
    currency: record.currency,
    direction,
    type: record.type as Transaction["type"],
    type_label: transactionTypeLabel(record.type),
    status: record.status,
    source: record.source,
    is_reconciled: record.isReconciled,
    exclude_from_budget: record.excludeFromBudget,
    notes: record.notes,
    transfer_id: record.transferId,
    category: record.category
      ? {
          id: record.category.id,
          name: record.category.name,
          slug: record.category.slug,
          color: record.category.color ?? "#64748b",
          type: record.category.type,
        }
      : null,
    created_at: toIsoStringOrNull(record.createdAt),
  };

  if (record.account) {
    transaction.account = {
      id: record.account.id,
      name: record.account.name,
      type: record.account.type,
    };
  }

  return transaction;
}

function dateFilter(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function getLegacyTransactions(
  request: Request,
  filters: TransactionFilters,
): Promise<TransactionsResponse> {
  const where: Prisma.TransactionWhereInput = { deletedAt: null };

  if (filters.account_id !== undefined) where.accountId = filters.account_id;
  if (filters.category_id !== undefined) where.categoryId = filters.category_id;
  if (filters.type) where.type = filters.type;

  const occurredOn: Prisma.DateTimeFilter = {};
  if (filters.from) {
    const from = dateFilter(filters.from);
    if (from) occurredOn.gte = from;
  }
  if (filters.to) {
    const to = dateFilter(filters.to);
    if (to) occurredOn.lte = to;
  }
  if (occurredOn.gte || occurredOn.lte) where.occurredOn = occurredOn;

  if (filters.search) {
    where.OR = [
      { description: { contains: filters.search } },
      { originalDescription: { contains: filters.search } },
      { reference: { contains: filters.search } },
    ];
  }

  const requestedPerPage = Math.min(100, Math.max(10, filters.per_page ?? 25));
  const requestedPage = Math.max(1, filters.page ?? 1);

  const [total, summaryRows] = await Promise.all([
    prisma.transaction.count({ where }),
    prisma.transaction.groupBy({
      by: ["type"],
      where,
      _sum: { amountMinor: true },
    }),
  ]);

  const page = paginate(total, requestedPerPage, requestedPage);

  const rows = await prisma.transaction.findMany({
    where,
    include: { account: true, category: true },
    orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
    skip: page.offset,
    take: page.perPage,
  });

  let income = 0n;
  let expenses = 0n;

  for (const row of summaryRows) {
    const totalMinor = row._sum.amountMinor ?? 0n;
    if (row.type === "income" || row.type === "interest") {
      income += totalMinor;
    }
    if (row.type === "expense" || row.type === "fee") {
      expenses += totalMinor < 0n ? -totalMinor : totalMinor;
    }
  }

  return {
    data: rows.map((row) => mapTransaction(row)),
    links: paginationLinks(request, page.meta),
    meta: page.meta,
    summary: {
      income_minor: toMoney(income),
      expenses_minor: toMoney(expenses),
      net_minor: toMoney(income) - toMoney(expenses),
    },
  };
}
