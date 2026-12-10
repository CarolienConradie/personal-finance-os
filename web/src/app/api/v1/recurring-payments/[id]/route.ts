import { connection } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { dateKey, startOfDay } from "@/lib/dates";
import {
  ensureAccountExists,
  ensureCategoryExists,
  handle,
  hasKey,
  json,
  noContent,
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

function paymentId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Recurring payment not found.", 404);
  }

  return parsed;
}

function dateChanged(current: Date | null, next: Date | null | undefined): boolean {
  if (next === undefined) {
    return false;
  }

  return (current ? dateKey(current) : null) !== (next ? dateKey(next) : null);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const paymentIdValue = paymentId(id);
    const payment = await prisma.recurringPayment.findFirst({
      where: { id: paymentIdValue, deletedAt: null },
      include: { account: true, transferToAccount: true, category: true },
    });

    if (!payment) {
      throw new ValidationError("Recurring payment not found.", 404);
    }

    const body = await readJsonObject(request);
    const data: Prisma.RecurringPaymentUncheckedUpdateInput = {};

    if (hasKey(body, "name")) {
      data.name = requiredString(body.name, "name", 120);
    }

    if (hasKey(body, "beneficiary_name")) {
      nullableString(body.beneficiary_name, "beneficiary_name", 120);
    }

    if (hasKey(body, "amount_minor")) {
      data.amountMinor = BigInt(requiredInt(body.amount_minor, "amount_minor", 1));
    }

    let accountId: number | undefined;

    if (hasKey(body, "account_id")) {
      accountId = requiredInt(body.account_id, "account_id");
      await ensureAccountExists(accountId);
      data.accountId = accountId;
    }

    if (hasKey(body, "category_id")) {
      const categoryId = nullableInt(body.category_id, "category_id");
      await ensureCategoryExists(categoryId ?? null);
      data.categoryId = categoryId ?? null;
    }

    let transferToAccountId: number | null | undefined;

    if (hasKey(body, "transfer_to_account_id")) {
      transferToAccountId = nullableInt(body.transfer_to_account_id, "transfer_to_account_id");
      await ensureAccountExists(transferToAccountId ?? null);
      data.transferToAccountId = transferToAccountId ?? null;
    }

    const effectiveAccountId = accountId ?? payment.accountId;

    if (
      transferToAccountId !== null
      && transferToAccountId !== undefined
      && transferToAccountId === effectiveAccountId
    ) {
      throw new ValidationError(
        "The transfer to account id field and account id field must be different.",
      );
    }

    let frequency: string | undefined;

    if (hasKey(body, "frequency")) {
      frequency = optionalEnum(body.frequency, "frequency", frequencies);
      data.frequency = frequency ?? payment.frequency;
    }

    let intervalCount: number | undefined;

    if (hasKey(body, "interval_count")) {
      intervalCount = requiredInt(body.interval_count, "interval_count", 1, 365);
      data.intervalCount = intervalCount;
    }

    let intervalDays: number | null | undefined;

    if (hasKey(body, "interval_days")) {
      intervalDays = nullableInt(body.interval_days, "interval_days", 1, 365);
      data.intervalDays = intervalDays ?? null;
    }

    if (frequency === "custom" && (intervalDays === null || intervalDays === undefined)) {
      throw new ValidationError(
        "The interval days field is required when frequency is custom.",
      );
    }

    let dayOfMonth: number | null | undefined;

    if (hasKey(body, "day_of_month")) {
      dayOfMonth = nullableInt(body.day_of_month, "day_of_month", 1, 31);
      data.dayOfMonth = dayOfMonth ?? null;
    }

    let startDate: Date | undefined;

    if (hasKey(body, "start_date")) {
      startDate = requiredDate(body.start_date, "start_date");
      data.startDate = startDate;
    }

    let endDate: Date | null | undefined;

    if (hasKey(body, "end_date")) {
      endDate = nullableDate(body.end_date, "end_date");
      data.endDate = endDate ?? null;

      if (endDate && endDate.getTime() < (startDate ?? payment.startDate).getTime()) {
        throw new ValidationError(
          "The end date field must be a date after or equal to start date.",
        );
      }
    }

    let isActive: boolean | undefined;

    if (hasKey(body, "is_active")) {
      isActive = optionalBoolean(body.is_active, "is_active");
      data.isActive = isActive ?? payment.isActive;
    }

    if (hasKey(body, "kind")) {
      data.kind = optionalEnum(body.kind, "kind", kinds) ?? payment.kind;
    }

    if (hasKey(body, "notes")) {
      data.notes = nullableString(body.notes, "notes", 500) ?? null;
    }

    const scheduleChanged = (hasKey(body, "frequency") && frequency !== payment.frequency)
      || (hasKey(body, "interval_count") && intervalCount !== payment.intervalCount)
      || (hasKey(body, "interval_days") && (intervalDays ?? null) !== payment.intervalDays)
      || (hasKey(body, "day_of_month") && (dayOfMonth ?? null) !== payment.dayOfMonth)
      || (hasKey(body, "start_date") && dateChanged(payment.startDate, startDate))
      || (hasKey(body, "end_date") && dateChanged(payment.endDate, endDate))
      || (hasKey(body, "is_active") && isActive !== payment.isActive);

    if (scheduleChanged) {
      await prisma.recurringOccurrence.deleteMany({
        where: {
          recurringPaymentId: payment.id,
          status: "scheduled",
          dueDate: { gte: startOfDay(new Date()) },
        },
      });
    }

    if (hasKey(body, "beneficiary_name")) {
      const beneficiaryName = nullableString(body.beneficiary_name, "beneficiary_name", 120);
      data.metadata = beneficiaryName ? { beneficiary: beneficiaryName } : {};
    }

    if (scheduleChanged) {
      data.nextDueDate = startDate ?? payment.startDate;
    }

    const updated = await prisma.recurringPayment.update({
      where: { id: payment.id },
      data,
      include: { account: true, transferToAccount: true, category: true },
    });

    if (scheduleChanged && updated.isActive) {
      await materialiseRecurringPayment(updated, recurringHorizon(updated.startDate));
    }

    return json({ data: serializeRecurringPayment(updated) });
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const paymentIdValue = paymentId(id);
    const payment = await prisma.recurringPayment.findFirst({
      where: { id: paymentIdValue, deletedAt: null },
      select: { id: true },
    });

    if (!payment) {
      throw new ValidationError("Recurring payment not found.", 404);
    }

    await prisma.recurringOccurrence.deleteMany({
      where: {
        recurringPaymentId: payment.id,
        status: "scheduled",
        dueDate: { gte: startOfDay(new Date()) },
      },
    });

    await prisma.recurringPayment.update({
      where: { id: payment.id },
      data: { deletedAt: new Date() },
    });

    return noContent();
  });
}
