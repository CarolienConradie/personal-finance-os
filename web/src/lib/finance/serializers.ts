import { dateKey } from "@/lib/dates";
import type {
  CreditScoreBand,
  ImportBatch,
  ImportRow,
  PaginationLinks,
  PaginationMeta,
} from "@/lib/finance/api";

export function toMoney(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

export function toMoneyOrNull(
  value: bigint | number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === "bigint" ? Number(value) : value;
}

export function toDateString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return dateKey(value);
}

export function toIsoString(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function jsonObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function stringArrayOrNull(value: unknown): string[] | null {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : null;
}

export function numberOrZero(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

export function booleanParam(
  searchParams: URLSearchParams,
  key: string,
  fallback: boolean,
): boolean {
  const value = searchParams.get(key);
  if (value === null) return fallback;
  return ["1", "true", "on", "yes"].includes(value.toLowerCase());
}

export function titleCase(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

const incomeKindLabels: Record<string, string> = {
  salary: "Salary",
  freelance: "Freelance",
  bonus: "Bonus",
  interest: "Interest",
  other: "Other",
};

export function incomeKindLabel(kind: string): string {
  return incomeKindLabels[kind] ?? titleCase(kind);
}

const recurringKindLabels: Record<string, string> = {
  debit_order: "Debit order",
  subscription: "Subscription",
  insurance: "Insurance",
  medical: "Medical",
  housing: "Housing",
  transport: "Transport",
  lifestyle: "Lifestyle",
  savings: "Savings",
  investment: "Investment",
  other: "Other",
};

export function recurringKindLabel(kind: string): string {
  return recurringKindLabels[kind] ?? titleCase(kind);
}

const frequencyLabels: Record<string, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  annually: "Annually",
  custom: "Custom",
};

export function frequencyLabel(frequency: string): string {
  return frequencyLabels[frequency] ?? titleCase(frequency);
}

export function monthlyEquivalent(frequency: string, amount: number): number {
  switch (frequency) {
    case "weekly":
      return Math.round((amount * 52) / 12);
    case "fortnightly":
      return Math.round((amount * 26) / 12);
    case "quarterly":
      return Math.round(amount / 3);
    case "annually":
      return Math.round(amount / 12);
    default:
      return amount;
  }
}

export const creditScoreBands: CreditScoreBand[] = [
  { key: "climbing", label: "Let's start climbing", min: 0, max: 598, tone: "terracotta" },
  { key: "on_up", label: "On the up", min: 599, max: 615, tone: "ochre" },
  { key: "good_ground", label: "On good ground", min: 616, max: 633, tone: "slate" },
  { key: "looking_bright", label: "Looking bright", min: 634, max: 657, tone: "emerald" },
  { key: "soaring_high", label: "Soaring high", min: 658, max: 740, tone: "emerald" },
];

export function creditScoreBandFor(score: number): CreditScoreBand {
  for (const band of creditScoreBands) {
    if (score <= band.max) return band;
  }
  return creditScoreBands[creditScoreBands.length - 1];
}

export function creditScoreBandLabel(band: string | null, score: number): string {
  const match = creditScoreBands.find((candidate) => candidate.key === band);
  return match ? match.label : creditScoreBandFor(score).label;
}

export function paginationMeta(
  total: number,
  perPage: number,
  currentPage: number,
  itemCount: number,
): PaginationMeta {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const offset = (currentPage - 1) * perPage;

  return {
    current_page: currentPage,
    from: itemCount === 0 ? null : offset + 1,
    last_page: lastPage,
    per_page: perPage,
    to: itemCount === 0 ? null : offset + itemCount,
    total,
  };
}

function pageUrl(baseUrl: string, page: number): string {
  const url = new URL(baseUrl);
  url.searchParams.set("page", String(page));
  return url.toString();
}

export function paginationLinks(
  baseUrl: string,
  currentPage: number,
  lastPage: number,
): PaginationLinks {
  return {
    first: pageUrl(baseUrl, 1),
    last: pageUrl(baseUrl, lastPage),
    prev: currentPage > 1 ? pageUrl(baseUrl, currentPage - 1) : null,
    next: currentPage < lastPage ? pageUrl(baseUrl, currentPage + 1) : null,
  };
}

interface ImportRowSource {
  id: number;
  rowNumber: number;
  parsedDate: Date | null;
  parsedDescription: string | null;
  parsedAmountMinor: bigint | null;
  parsedBalanceMinor: bigint | null;
  parsedReference: string | null;
  status: string;
  rawData: unknown;
  error: string | null;
  transactionId: number | null;
}

interface ImportBatchSource {
  id: number;
  originalFilename: string;
  format: string;
  parser: string | null;
  status: string;
  statementFrom: Date | null;
  statementTo: Date | null;
  rowsTotal: number;
  rowsImported: number;
  duplicatesDetected: number;
  errorCount: number;
  errors: unknown;
  metadata: unknown;
  importedAt: Date | null;
  createdAt: Date | null;
  account: {
    id: number;
    name: string;
    institution: string | null;
    currency: string;
  } | null;
  rows?: ImportRowSource[];
  _count?: { rows: number };
}

function mapImportRow(row: ImportRowSource): ImportRow {
  const raw = jsonObject(row.rawData);
  const suggestedType =
    typeof raw.suggested_type === "string"
      ? raw.suggested_type
      : (row.parsedAmountMinor ?? 0n) >= 0n
        ? "income"
        : "expense";

  return {
    id: row.id,
    row_number: row.rowNumber,
    occurred_on: toDateString(row.parsedDate),
    description: row.parsedDescription,
    amount_minor: toMoneyOrNull(row.parsedAmountMinor),
    balance_minor: toMoneyOrNull(row.parsedBalanceMinor),
    reference: row.parsedReference,
    status: row.status as ImportRow["status"],
    suggested_type: suggestedType,
    suggested_category_id:
      typeof raw.suggested_category_id === "number" ? raw.suggested_category_id : null,
    error: row.error,
    transaction_id: row.transactionId,
  };
}

export function mapImportBatch(batch: ImportBatchSource): ImportBatch {
  const metadata = jsonObject(batch.metadata);
  const mapped: ImportBatch = {
    id: batch.id,
    original_filename: batch.originalFilename,
    format: batch.format,
    parser: batch.parser,
    status: batch.status as ImportBatch["status"],
    statement_from: toDateString(batch.statementFrom),
    statement_to: toDateString(batch.statementTo),
    rows_total: batch.rowsTotal,
    rows_imported: batch.rowsImported,
    duplicates_detected: batch.duplicatesDetected,
    duplicates_skipped: numberOrZero(metadata.duplicates_skipped),
    error_count: batch.errorCount,
    errors: stringArray(batch.errors),
    warnings: stringArray(metadata.warnings),
    text_preview: typeof metadata.text_preview === "string" ? metadata.text_preview : null,
    imported_at: toIsoString(batch.importedAt),
    created_at: toIsoString(batch.createdAt),
    account: batch.account
      ? {
          id: batch.account.id,
          name: batch.account.name,
          institution: batch.account.institution,
          currency: batch.account.currency,
        }
      : null,
  };

  if (batch._count) {
    mapped.rows_count = batch._count.rows;
  }

  if (batch.rows) {
    mapped.rows = batch.rows.map(mapImportRow);
  }

  return mapped;
}
