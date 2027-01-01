import "server-only";
import { addMonthsNoOverflow, dateKey, fromDateKey, startOfDay, startOfMonth } from "@/lib/dates";
import type {
  AccountModel,
  CategoryModel,
  CommitmentModel,
  CreditScoreModel,
  GoalModel,
  ImportBatchModel,
  ImportRowModel,
  PayslipModel,
  RecurringOccurrenceModel,
  RecurringPaymentModel,
} from "@/generated/prisma/models";
import type {
  Commitment,
  CreditScore,
  Goal,
  ImportBatch,
  ImportRow,
  Payslip,
  RecurringPayment,
} from "@/lib/finance/api";
import { payslipDeductions } from "@/lib/finance/payslip-deductions";

export const creditScoreBands = [
  { key: "climbing", label: "Let's start climbing", min: 0, max: 598, tone: "terracotta" },
  { key: "on_up", label: "On the up", min: 599, max: 615, tone: "ochre" },
  { key: "good_ground", label: "On good ground", min: 616, max: 633, tone: "slate" },
  { key: "looking_bright", label: "Looking bright", min: 634, max: 657, tone: "emerald" },
  { key: "soaring_high", label: "Soaring high", min: 658, max: 740, tone: "emerald" },
] as const;

export function creditScoreBandFor(score: number) {
  for (const band of creditScoreBands) {
    if (score <= band.max) {
      return band;
    }
  }

  return creditScoreBands[creditScoreBands.length - 1];
}

export function creditScoreBandLabel(key: string | null, score: number): string {
  const band = creditScoreBands.find((candidate) => candidate.key === key);

  return (band ?? creditScoreBandFor(score)).label;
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

const frequencyLabels: Record<string, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  annually: "Annually",
  custom: "Custom",
};

export function recurringKindLabel(kind: string): string {
  return recurringKindLabels[kind] ?? kind;
}

export function frequencyLabel(frequency: string): string {
  return frequencyLabels[frequency] ?? frequency;
}

export function toMoney(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }

  return typeof value === "bigint" ? Number(value) : value;
}

export function toMoneyOrNull(value: bigint | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  return typeof value === "bigint" ? Number(value) : value;
}

export function toDateStringOrNull(value: Date | null | undefined): string | null {
  if (!value) {
    return null;
  }

  return dateKey(value);
}

export function toIsoOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  return value.filter((item): item is string => typeof item === "string");
}

function addMonthsOverflow(date: Date, months: number): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function diffInDays(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);
}

function diffInMonths(from: Date, to: Date): number {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12
    + (to.getUTCMonth() - from.getUTCMonth());

  if (months > 0) {
    months -= from.getUTCDate() > to.getUTCDate() ? 1 : 0;
  } else if (months < 0) {
    months += from.getUTCDate() < to.getUTCDate() ? 1 : 0;
  }

  const ascending = from.getTime() <= to.getTime();
  const sign = ascending ? 1 : -1;
  const absoluteMonths = Math.abs(months);
  const [start, end] = ascending ? [from, to] : [to, from];
  const floorEnd = addMonthsOverflow(start, absoluteMonths);

  if (floorEnd.getTime() >= end.getTime()) {
    return sign * absoluteMonths;
  }

  const ceilEnd = addMonthsOverflow(start, absoluteMonths + 1);
  const daysToFloor = Math.abs(diffInDays(floorEnd, end));
  const daysToCeil = Math.abs(diffInDays(end, ceilEnd));

  return sign * (absoluteMonths + daysToFloor / (daysToCeil + daysToFloor));
}

type GoalWithRelations = GoalModel & {
  account?: AccountModel | null;
  category?: CategoryModel | null;
};

export function serializeGoal(
  goal: GoalWithRelations,
  accountBalanceMinor?: bigint | null,
): Goal {
  const now = new Date();
  const today = startOfDay(now);
  const accountBalance = goal.accountId !== null ? (accountBalanceMinor ?? null) : null;
  const current = accountBalance ?? goal.currentMinor;
  const target = goal.targetMinor;
  const remaining = target > current ? target - current : 0n;
  const monthly = goal.monthlyContributionMinor > 0n ? goal.monthlyContributionMinor : 0n;
  const monthsRemaining = monthly > 0n ? Math.ceil(Number(remaining) / Number(monthly)) : null;
  const projectedDate = monthsRemaining !== null
    ? dateKey(addMonthsNoOverflow(startOfMonth(now), monthsRemaining))
    : null;
  const targetDateKey = goal.targetDate ? dateKey(goal.targetDate) : null;
  const onTrack = targetDateKey && projectedDate
    ? fromDateKey(projectedDate).getTime() <= fromDateKey(targetDateKey).getTime()
    : true;
  const requiredMonthly = targetDateKey && goal.targetDate && goal.targetDate.getTime() > now.getTime()
    ? Math.ceil(Number(remaining) / Math.max(1, diffInMonths(today, goal.targetDate)))
    : null;
  const progressPercent = target > 0n
    ? Math.min(100, Math.round((Number(current) / Number(target)) * 1000) / 10)
    : 0;

  return {
    id: goal.id,
    name: goal.name,
    target_minor: toMoney(target),
    current_minor: toMoney(current),
    account_balance_minor: toMoneyOrNull(accountBalance),
    remaining_minor: toMoney(remaining),
    target_date: targetDateKey,
    monthly_contribution_minor: toMoney(monthly),
    required_monthly_minor: requiredMonthly ?? 0,
    priority: goal.priority,
    status: goal.status,
    progress_percent: progressPercent,
    projected_completion_date: projectedDate,
    on_track: onTrack,
    notes: goal.notes,
    account: goal.account ? { id: goal.account.id, name: goal.account.name } : null,
    category: goal.category
      ? {
          id: goal.category.id,
          name: goal.category.name,
          color: goal.category.color ?? "#64748b",
        }
      : null,
  };
}

type RecurringPaymentWithRelations = RecurringPaymentModel & {
  account?: AccountModel | null;
  transferToAccount?: AccountModel | null;
  category?: CategoryModel | null;
  occurrences?: RecurringOccurrenceModel[];
};

export function serializeRecurringOccurrence(occurrence: RecurringOccurrenceModel) {
  return {
    id: occurrence.id,
    recurring_payment_id: occurrence.recurringPaymentId,
    due_date: dateKey(occurrence.dueDate),
    amount_minor: toMoney(occurrence.amountMinor),
    status: occurrence.status,
    paid_at: toIsoOrNull(occurrence.paidAt),
    transaction_id: occurrence.transactionId,
    notes: occurrence.notes,
  };
}

export function serializeRecurringPayment(
  payment: RecurringPaymentWithRelations,
): Omit<RecurringPayment, "occurrences"> & { occurrences?: RecurringPayment["occurrences"] } {
  const metadata = asRecord(payment.metadata);
  const beneficiary = typeof metadata.beneficiary === "string" && metadata.beneficiary !== ""
    ? metadata.beneficiary
    : null;
  const result: Omit<RecurringPayment, "occurrences"> & {
    occurrences?: RecurringPayment["occurrences"];
  } = {
    id: payment.id,
    name: payment.name,
    kind: payment.kind,
    kind_label: recurringKindLabel(payment.kind),
    amount_minor: toMoney(payment.amountMinor),
    currency: payment.currency,
    frequency: payment.frequency,
    frequency_label: frequencyLabel(payment.frequency),
    interval_count: payment.intervalCount,
    interval_days: payment.intervalDays,
    account_id: payment.accountId,
    category_id: payment.categoryId,
    transfer_to_account_id: payment.transferToAccountId,
    day_of_month: payment.dayOfMonth,
    start_date: toDateStringOrNull(payment.startDate),
    end_date: toDateStringOrNull(payment.endDate),
    next_due_date: toDateStringOrNull(payment.nextDueDate),
    is_active: payment.isActive,
    is_transfer: payment.transferToAccountId !== null || beneficiary !== null,
    beneficiary_name: beneficiary,
    notes: payment.notes,
    account: payment.account ? { id: payment.account.id, name: payment.account.name } : null,
    transfer_to_account: payment.transferToAccount
      ? { id: payment.transferToAccount.id, name: payment.transferToAccount.name }
      : null,
    category: payment.category
      ? {
          id: payment.category.id,
          name: payment.category.name,
          color: payment.category.color ?? "#64748b",
        }
      : null,
  };

  if (payment.occurrences !== undefined) {
    result.occurrences = payment.occurrences.map(serializeRecurringOccurrence);
  }

  return result;
}

type CommitmentWithRelations = CommitmentModel & {
  account?: AccountModel | null;
  category?: CategoryModel | null;
};

export function serializeCommitment(commitment: CommitmentWithRelations): Commitment {
  return {
    id: commitment.id,
    description: commitment.description,
    amount_minor: toMoney(commitment.amountMinor),
    currency: commitment.currency,
    due_date: dateKey(commitment.dueDate),
    status: commitment.status,
    recurrence: commitment.recurrence,
    reminder_days_before: commitment.reminderDaysBefore,
    account_id: commitment.accountId,
    category_id: commitment.categoryId,
    transfer_to_account_id: commitment.transferToAccountId,
    paid_at: toIsoOrNull(commitment.paidAt),
    is_transfer: commitment.transferToAccountId !== null,
    notes: commitment.notes,
    account: commitment.account ? { id: commitment.account.id, name: commitment.account.name } : null,
    category: commitment.category
      ? {
          id: commitment.category.id,
          name: commitment.category.name,
          color: commitment.category.color ?? "#64748b",
        }
      : null,
  };
}

export function serializeCreditScore(score: CreditScoreModel): CreditScore {
  const band = score.band ?? creditScoreBandFor(score.score).key;

  return {
    id: score.id,
    score: score.score,
    bureau: score.bureau,
    band,
    band_label: creditScoreBandLabel(score.band, score.score),
    recorded_on: dateKey(score.recordedOn),
    source: score.source,
    notes: score.notes,
    factors: asStringArray(score.factors),
    created_at: toIsoOrNull(score.createdAt),
  };
}

type ImportBatchWithRelations = ImportBatchModel & {
  account?: AccountModel | null;
  rows?: ImportRowModel[];
};

export function serializeImportRow(row: ImportRowModel): ImportRow {
  const rawData = asRecord(row.rawData);
  const suggestedType = typeof rawData.suggested_type === "string"
    ? rawData.suggested_type
    : row.parsedAmountMinor === null || row.parsedAmountMinor >= 0n
      ? "income"
      : "expense";
  const suggestedCategoryId = typeof rawData.suggested_category_id === "number"
    ? rawData.suggested_category_id
    : null;

  return {
    id: row.id,
    row_number: row.rowNumber,
    occurred_on: toDateStringOrNull(row.parsedDate),
    description: row.parsedDescription,
    amount_minor: toMoneyOrNull(row.parsedAmountMinor),
    balance_minor: toMoneyOrNull(row.parsedBalanceMinor),
    reference: row.parsedReference,
    status: row.status as ImportRow["status"],
    suggested_type: suggestedType,
    suggested_category_id: suggestedCategoryId,
    error: row.error,
    transaction_id: row.transactionId,
  };
}

export function serializeImportBatch(
  batch: ImportBatchWithRelations,
  rowsCount?: number,
): Omit<ImportBatch, "rows" | "rows_count"> & { rows_count?: number; rows?: ImportRow[] } {
  const metadata = asRecord(batch.metadata);
  const duplicatesSkipped = typeof metadata.duplicates_skipped === "number"
    ? metadata.duplicates_skipped
    : 0;
  const warnings = Array.isArray(metadata.warnings)
    ? metadata.warnings.filter((warning): warning is string => typeof warning === "string")
    : [];
  const textPreview = typeof metadata.text_preview === "string" ? metadata.text_preview : null;
  const errors = Array.isArray(batch.errors)
    ? batch.errors.filter((error): error is string => typeof error === "string")
    : [];
  const result: Omit<ImportBatch, "rows" | "rows_count"> & {
    rows_count?: number;
    rows?: ImportRow[];
  } = {
    id: batch.id,
    original_filename: batch.originalFilename,
    format: batch.format,
    parser: batch.parser,
    status: batch.status as ImportBatch["status"],
    statement_from: toDateStringOrNull(batch.statementFrom),
    statement_to: toDateStringOrNull(batch.statementTo),
    rows_total: batch.rowsTotal,
    rows_imported: batch.rowsImported,
    duplicates_detected: batch.duplicatesDetected,
    duplicates_skipped: duplicatesSkipped,
    error_count: batch.errorCount,
    errors,
    warnings,
    text_preview: textPreview,
    imported_at: toIsoOrNull(batch.importedAt),
    created_at: toIsoOrNull(batch.createdAt),
    account: batch.account
      ? {
          id: batch.account.id,
          name: batch.account.name,
          institution: batch.account.institution,
          currency: batch.account.currency,
        }
      : null,
  };

  if (rowsCount !== undefined) {
    result.rows_count = rowsCount;
  }

  if (batch.rows !== undefined) {
    result.rows = batch.rows.map(serializeImportRow);
  }

  return result;
}

type PayslipWithRelations = PayslipModel & {
  incomeSource?: {
    id: number;
    name: string;
    netAmountMinor: bigint;
  } | null;
};

export function serializePayslip(payslip: PayslipWithRelations): Payslip {
  const metadata = asRecord(payslip.metadata);
  const warnings = Array.isArray(metadata.warnings)
    ? metadata.warnings.filter((warning): warning is string => typeof warning === "string")
    : [];

  return {
    id: payslip.id,
    original_filename: payslip.originalFilename,
    mime_type: payslip.mimeType,
    size_bytes: toMoney(payslip.sizeBytes),
    employer: payslip.employer,
    period_start: toDateStringOrNull(payslip.periodStart),
    period_end: toDateStringOrNull(payslip.periodEnd),
    pay_date: toDateStringOrNull(payslip.payDate),
    gross_minor: toMoneyOrNull(payslip.grossMinor),
    net_minor: toMoneyOrNull(payslip.netMinor),
    paye_minor: toMoneyOrNull(payslip.payeMinor),
    uif_minor: toMoneyOrNull(payslip.uifMinor),
    deductions_minor: toMoneyOrNull(payslip.deductionsMinor),
    deductions: payslipDeductions(payslip.extractedText),
    parse_status: payslip.parseStatus,
    warnings,
    text_preview: payslip.extractedText ? payslip.extractedText.slice(0, 1200) : null,
    income_source_id: payslip.incomeSourceId,
    income_source: payslip.incomeSource
      ? {
          id: payslip.incomeSource.id,
          name: payslip.incomeSource.name,
          net_amount_minor: toMoney(payslip.incomeSource.netAmountMinor),
        }
      : null,
    created_at: toIsoOrNull(payslip.createdAt),
  };
}
