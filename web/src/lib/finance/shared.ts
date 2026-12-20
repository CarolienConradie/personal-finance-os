import { dateKey } from "@/lib/dates";
import type { PaginationLinks, PaginationMeta } from "@/lib/finance/api";

export function toMoney(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

export function toMoneyOrNull(value: bigint | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === "bigint" ? Number(value) : value;
}

export function toDateString(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return dateKey(value);
}

export function toDateStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return toDateString(value);
}

export function toIsoStringOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function titleCase(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

const accountTypeLabels: Record<string, string> = {
  cheque: "Cheque account",
  savings: "Savings account",
  credit_card: "Credit card",
  investment: "Investment",
  loan: "Loan",
  cash: "Cash",
};

export function accountTypeLabel(type: string): string {
  return accountTypeLabels[type] ?? titleCase(type);
}

const transactionTypeLabels: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  interest: "Interest",
  fee: "Fee",
  growth: "Investment growth",
};

export function transactionTypeLabel(type: string): string {
  return transactionTypeLabels[type] ?? titleCase(type);
}

const savingsProductLabels: Record<string, string> = {
  tfsa: "Tax-free savings",
  notice: "Notice savings",
  emergency: "Emergency fund",
  home_deposit: "Home deposit",
  retirement_annuity: "Retirement annuity",
  other: "Other",
};

export function savingsProductLabel(productType: string | null | undefined): string {
  if (!productType) return "";
  return savingsProductLabels[productType] ?? titleCase(productType);
}

const paymentStrategyLabels: Record<string, string> = {
  minimum: "Minimum payment",
  statement: "Full statement balance",
  full_balance: "Pay off entire card",
};

export type PaymentStrategy = "minimum" | "statement" | "full_balance";

export function paymentStrategyValue(value: string | null | undefined): PaymentStrategy {
  if (value === "statement" || value === "full_balance") return value;
  return "minimum";
}

export function paymentStrategyLabel(value: string | null | undefined): string {
  return paymentStrategyLabels[paymentStrategyValue(value)];
}

const groupPrefixes: Array<[string, string[]]> = [
  ["essentials", ["housing", "housing.", "living", "living."]],
  ["lifestyle", ["lifestyle", "lifestyle."]],
  ["financial", ["financial", "financial."]],
];

export function groupForSlug(slug: string): string {
  for (const [group, prefixes] of groupPrefixes) {
    if (prefixes.some((prefix) => slug.startsWith(prefix))) {
      return group;
    }
  }
  return "other";
}

export const budgetGroups: Array<{ id: string; label: string }> = [
  { id: "essentials", label: "Essentials" },
  { id: "lifestyle", label: "Lifestyle" },
  { id: "financial", label: "Fees & financial" },
];

/**
 * Transfers in these categories are not budget spend, because the money they move is
 * already counted somewhere else:
 *  - a credit card payment settles card spending that has already hit its envelopes,
 *  - a bond/flat repayment is tracked against the property, not the month's spending.
 *
 * Saving and investing deliberately stay OUT of this set: putting money away is a
 * planned line in the budget ("pay yourself first"), so a savings transfer counts
 * against its envelope. To keep a one-off top-up out of the budget — sweeping leftover
 * cash into savings at month end, say — flag that single transaction as off-budget
 * rather than excluding the whole category.
 */
/**
 * Statuses that count as money that has moved: toward account balances, and toward
 * spending wherever it is measured (budget envelopes, the dashboard, forecast accuracy).
 *
 * A pending charge is money already spent — it just has not cleared. Leaving it out
 * overstates a cheque balance and, on a credit card, makes a card look further in
 * credit than it is. Counting it in balances but not in spending was worse still: a
 * card charge imported as pending lowered the card balance but left the budget
 * untouched until a later statement cleared it. When the cleared charge arrives on a
 * later statement with the same amount, the import settles the pending row in place
 * rather than adding a second one.
 */
export const countedStatuses = ["posted", "pending"] as const;

export const transferCategorySlugs = new Set([
  "financial.credit_card_payment",
  "housing.flat_repayment",
]);

/** How many days apart the two sides of a move between your own accounts can be dated. */
export const ownTransferDays = 3;

/** Child categories that never roll up into a budget suggestion. */
export const excludedFromBudgetSlugs = new Set([
  ...transferCategorySlugs,
  "financial.savings_transfer",
  "financial.investments",
  "financial.retirement",
  "financial.other",
]);

export function descendantIds(
  categoryId: number,
  categories: Array<{ id: number; parentId: number | null }>,
): number[] {
  const ids = new Set<number>([categoryId]);
  let frontier = [categoryId];

  while (frontier.length > 0) {
    const next: number[] = [];
    for (const category of categories) {
      if (category.parentId !== null && frontier.includes(category.parentId) && !ids.has(category.id)) {
        ids.add(category.id);
        next.push(category.id);
      }
    }
    frontier = next;
  }

  return [...ids];
}

export function sumBigInt(values: bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}

export function metadataColor(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const color = (metadata as { color?: unknown }).color;
  return typeof color === "string" ? color : null;
}

export function metadataBeneficiary(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const beneficiary = (metadata as { beneficiary?: unknown }).beneficiary;
  return typeof beneficiary === "string" && beneficiary !== "" ? beneficiary : null;
}

export function normaliseMerchant(description: string): string {
  const parts = description.split("|").map((part) => part.trim());
  let text = description;

  if (parts.length >= 4 && parts[3] !== "") {
    text = `${parts[2]} ${parts[3]}`.trim();
  }

  text = text.toLowerCase();
  text = text.replace(/^\d{4}-\d{2}-\d{2}\s*\|\s*\d{2}:\d{2}:\d{2}\s*\|\s*/u, "");
  text = text.replace(/^\d{1,2}\s+\d{1,2}\s+\d{2,4}\s+\d{1,2}\s+\d{1,2}\s+/u, "");
  text = text.replace(/\d{3,}/gu, " ");
  text = text.replace(/[^a-z0-9% ]+/gu, " ");
  text = text.replace(/\s+/gu, " ").trim();
  text = text.replace(/\s+\d{1,2}$/u, "");

  return text.replace(/\s+/gu, " ").trim();
}

export function normaliseDetectedDescription(description: string): string {
  let text = description.toLowerCase();
  text = text.replace(/\d{3,}/gu, " ");
  text = text.replace(/[^a-z0-9]+/gu, " ");
  return text.replace(/\s+/gu, " ").trim();
}

/** The words of a payment's name worth looking for in a bank description. */
export function merchantWords(name: string): string[] {
  return normaliseDetectedDescription(name)
    .split(" ")
    .filter((word) => word.length >= 4 && word !== "payment");
}

export function paginate(total: number, requestedPerPage: number, requestedPage: number) {
  const perPage = Math.min(Math.max(requestedPerPage, 1), 100);
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const currentPage = Math.min(Math.max(requestedPage, 1), lastPage);
  const from = total === 0 ? null : (currentPage - 1) * perPage + 1;
  const to = total === 0 ? null : Math.min(currentPage * perPage, total);
  const meta: PaginationMeta = {
    current_page: currentPage,
    from,
    last_page: lastPage,
    per_page: perPage,
    to,
    total,
  };
  return {
    perPage,
    currentPage,
    lastPage,
    offset: (currentPage - 1) * perPage,
    meta,
  };
}

function pageUrl(request: Request, page: number): string {
  const url = new URL(request.url);
  url.searchParams.set("page", String(page));
  return url.toString();
}

export function paginationLinks(request: Request, meta: PaginationMeta): PaginationLinks {
  if (meta.total === 0) {
    return { first: null, last: null, prev: null, next: null };
  }
  return {
    first: pageUrl(request, 1),
    last: pageUrl(request, meta.last_page),
    prev: meta.current_page > 1 ? pageUrl(request, meta.current_page - 1) : null,
    next: meta.current_page < meta.last_page ? pageUrl(request, meta.current_page + 1) : null,
  };
}

export function parsePage(value: string | null, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function parseId(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null;
}

/**
 * Ids from a query parameter that may repeat (`?account_id=1&account_id=2`) or hold
 * a comma list (`?account_id=1,2`). Ids that do not parse are dropped, as parseId
 * drops them, and each id comes back once.
 */
export function parseIdList(values: string[]): number[] {
  const ids = values.flatMap((value) => value.split(",")).map((part) => parseId(part.trim()));
  return [...new Set(ids.filter((id): id is number => id !== null))];
}

export function parseDateParam(value: string | null): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return undefined;
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
