import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { startOfDay } from "@/lib/dates";
import type { Occurrence, RecurringPayment } from "@/lib/finance/api";
import {
  ensureAccountExists,
  ensureCategoryExists,
  handle,
  json,
  nullableDate,
  nullableInt,
  nullableString,
  optionalBoolean,
  optionalEnum,
  readJsonObject,
  requiredDate,
  requiredInt,
  requiredString,
  ValidationError,
} from "@/lib/finance/http";
import { materialiseRecurringPayment, recurringHorizon } from "@/lib/finance/mutations";
import { serializeRecurringPayment } from "@/lib/finance/serialize";
import {
  booleanParam,
  frequencyLabel,
  jsonObject,
  monthlyEquivalent,
  recurringKindLabel,
  toDateString,
  toIsoString,
  toMoney,
} from "@/lib/finance/serializers";

const frequencies = [
  "weekly",
  "fortnightly",
  "monthly",
  "quarterly",
  "annually",
  "custom",
] as const;

const kinds = [
  "debit_order",
  "subscription",
  "insurance",
  "medical",
  "housing",
  "transport",
  "lifestyle",
  "savings",
  "investment",
  "other",
] as const;

export async function POST(request: Request) {
  return handle(async () => {
    await connection();
    const body = await readJsonObject(request);

    const name = requiredString(body.name, "name", 120);
    const amountMinor = requiredInt(body.amount_minor, "amount_minor", 1);
    const accountId = requiredInt(body.account_id, "account_id");
    const categoryId = nullableInt(body.category_id, "category_id");
    const transferToAccountId = nullableInt(
      body.transfer_to_account_id,
      "transfer_to_account_id",
    );
    const frequency = optionalEnum(body.frequency, "frequency", frequencies) ?? "monthly";
    const intervalCount = body.interval_count === undefined
      ? 1
      : requiredInt(body.interval_count, "interval_count", 1, 365);
    const intervalDays = nullableInt(body.interval_days, "interval_days", 1, 365);
    const dayOfMonth = nullableInt(body.day_of_month, "day_of_month", 1, 31);
    const startDate = requiredDate(body.start_date, "start_date");
    const endDate = nullableDate(body.end_date, "end_date");
    const isActive = optionalBoolean(body.is_active, "is_active");
    const kind = optionalEnum(body.kind, "kind", kinds) ?? "housing";
    const notes = nullableString(body.notes, "notes", 500);
    const beneficiaryName = nullableString(body.beneficiary_name, "beneficiary_name", 120);

    if (transferToAccountId === null || transferToAccountId === undefined) {
      if (beneficiaryName === null || beneficiaryName === undefined || beneficiaryName === "") {
        throw new ValidationError(
          "The beneficiary name field is required when transfer to account id is not present.",
        );
      }
    }

    if (frequency === "custom" && (intervalDays === null || intervalDays === undefined)) {
      throw new ValidationError(
        "The interval days field is required when frequency is custom.",
      );
    }

    if (endDate && endDate.getTime() < startDate.getTime()) {
      throw new ValidationError(
        "The end date field must be a date after or equal to start date.",
      );
    }

    if (
      transferToAccountId !== null
      && transferToAccountId !== undefined
      && transferToAccountId === accountId
    ) {
      throw new ValidationError(
        "The transfer to account id field and account id field must be different.",
      );
    }

    await ensureAccountExists(accountId);
    await ensureAccountExists(transferToAccountId ?? null);
    await ensureCategoryExists(categoryId ?? null);

    const payment = await prisma.recurringPayment.create({
      data: {
        name,
        kind,
        accountId,
        categoryId: categoryId ?? null,
        transferToAccountId: transferToAccountId ?? null,
        amountMinor: BigInt(amountMinor),
        currency: "ZAR",
        frequency,
        intervalCount,
        intervalDays: intervalDays ?? null,
        dayOfMonth: dayOfMonth ?? startDate.getUTCDate(),
        startDate,
        endDate: endDate ?? null,
        nextDueDate: startDate,
        isActive: isActive ?? true,
        notes: notes ?? null,
        metadata: beneficiaryName ? { beneficiary: beneficiaryName } : {},
        createdAt: new Date(),
      },
      include: { account: true, transferToAccount: true, category: true },
    });

    await materialiseRecurringPayment(payment, recurringHorizon(payment.startDate));

    return json({ data: serializeRecurringPayment(payment) }, 201);
  });
}

function beneficiaryName(metadata: unknown): string | null {
  const value = jsonObject(metadata).beneficiary;
  return typeof value === "string" && value !== "" ? value : null;
}

export async function GET(request: NextRequest) {
  await connection();

  const activeOnly = booleanParam(request.nextUrl.searchParams, "active_only", true);
  const today = startOfDay(new Date());

  const payments = await prisma.recurringPayment.findMany({
    where: {
      deletedAt: null,
      ...(activeOnly ? { isActive: true } : {}),
    },
    include: {
      account: true,
      category: true,
      transferToAccount: true,
      occurrences: {
        where: { dueDate: { gte: today } },
        orderBy: { dueDate: "asc" },
        take: 6,
      },
    },
    orderBy: [{ nextDueDate: "asc" }, { name: "asc" }],
  });

  const data: RecurringPayment[] = payments.map((payment) => {
    const beneficiary = beneficiaryName(payment.metadata);
    const isTransfer = payment.transferToAccountId !== null || beneficiary !== null;

    return {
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
      start_date: toDateString(payment.startDate),
      end_date: toDateString(payment.endDate),
      next_due_date: toDateString(payment.nextDueDate),
      is_active: payment.isActive,
      is_transfer: isTransfer,
      beneficiary_name: beneficiary,
      notes: payment.notes,
      account: payment.account
        ? { id: payment.account.id, name: payment.account.name }
        : null,
      transfer_to_account: payment.transferToAccount
        ? { id: payment.transferToAccount.id, name: payment.transferToAccount.name }
        : null,
      category: payment.category
        ? {
            id: payment.category.id,
            name: payment.category.name,
            color: payment.category.color ?? "",
          }
        : null,
      occurrences: payment.occurrences.map(
        (occurrence): Occurrence => ({
          id: occurrence.id,
          due_date: toDateString(occurrence.dueDate) ?? "",
          amount_minor: toMoney(occurrence.amountMinor),
          status: occurrence.status,
          paid_at: toIsoString(occurrence.paidAt),
          transaction_id: occurrence.transactionId,
        }),
      ),
    };
  });

  const monthlyEquivalents = data.map((payment) => ({
    amount: monthlyEquivalent(payment.frequency, payment.amount_minor),
    isTransfer: payment.is_transfer,
  }));

  const summary = {
    count: data.length,
    monthly_equivalent_minor: monthlyEquivalents.reduce(
      (total, payment) => total + payment.amount,
      0,
    ),
    monthly_expenses_minor: monthlyEquivalents
      .filter((payment) => !payment.isTransfer)
      .reduce((total, payment) => total + payment.amount, 0),
    monthly_transfers_minor: monthlyEquivalents
      .filter((payment) => payment.isTransfer)
      .reduce((total, payment) => total + payment.amount, 0),
  };

  return NextResponse.json({ data, summary });
}
