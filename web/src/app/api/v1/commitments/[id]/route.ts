import { connection } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import {
  ensureAccountExists,
  ensureCategoryExists,
  handle,
  hasKey,
  json,
  noContent,
  nullableInt,
  nullableString,
  optionalEnum,
  readJsonObject,
  requiredDate,
  requiredInt,
  requiredString,
  ValidationError,
} from "@/lib/finance/http";
import { findObligationTransaction } from "@/lib/finance/mutations";
import { serializeCommitment } from "@/lib/finance/serialize";

const statuses = ["unpaid", "paid", "cancelled"] as const;

function commitmentId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Commitment not found.", 404);
  }

  return parsed;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const commitmentIdValue = commitmentId(id);
    const commitment = await prisma.commitment.findFirst({
      where: { id: commitmentIdValue, deletedAt: null },
      include: { account: true, category: true },
    });

    if (!commitment) {
      throw new ValidationError("Commitment not found.", 404);
    }

    const body = await readJsonObject(request);
    const data: Prisma.CommitmentUncheckedUpdateInput = {};

    if (hasKey(body, "description")) {
      data.description = requiredString(body.description, "description", 120);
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

    if (hasKey(body, "transfer_to_account_id")) {
      const transferToAccountId = nullableInt(
        body.transfer_to_account_id,
        "transfer_to_account_id",
      );
      await ensureAccountExists(transferToAccountId ?? null);
      data.transferToAccountId = transferToAccountId ?? null;

      if (
        transferToAccountId !== null
        && transferToAccountId !== undefined
        && transferToAccountId === (accountId ?? commitment.accountId)
      ) {
        throw new ValidationError(
          "The transfer to account id field and account id field must be different.",
        );
      }
    }

    if (hasKey(body, "due_date")) {
      data.dueDate = requiredDate(body.due_date, "due_date");
    }

    if (hasKey(body, "status")) {
      data.status = optionalEnum(body.status, "status", statuses) ?? commitment.status;
    }

    if (hasKey(body, "reminder_days_before")) {
      const reminderDaysBefore = nullableInt(
        body.reminder_days_before,
        "reminder_days_before",
        0,
        365,
      );

      if (reminderDaysBefore !== null && reminderDaysBefore !== undefined) {
        data.reminderDaysBefore = reminderDaysBefore;
      }
    }

    if (hasKey(body, "notes")) {
      data.notes = nullableString(body.notes, "notes", 500) ?? null;
    }

    if (data.status === "paid") {
      data.paidAt = commitment.paidAt ?? new Date();

      // Attach the bank line that paid it, so the forecast accuracy panel reports it as
      // matched rather than as spending nobody planned for.
      if (commitment.transactionId === null) {
        data.transactionId = await findObligationTransaction({
          accountId: accountId ?? commitment.accountId,
          amountMinor: data.amountMinor === undefined
            ? commitment.amountMinor
            : BigInt(data.amountMinor as bigint),
          dueDate: (data.dueDate as Date | undefined) ?? commitment.dueDate,
          description: (data.description as string | undefined) ?? commitment.description,
        });
      }
    }

    if (data.status === "unpaid" || data.status === "cancelled") {
      data.paidAt = null;
      data.transactionId = null;
    }

    const updated = await prisma.commitment.update({
      where: { id: commitment.id },
      data,
      include: { account: true, category: true },
    });

    return json({ data: serializeCommitment(updated) });
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const commitmentIdValue = commitmentId(id);
    const commitment = await prisma.commitment.findFirst({
      where: { id: commitmentIdValue, deletedAt: null },
      select: { id: true },
    });

    if (!commitment) {
      throw new ValidationError("Commitment not found.", 404);
    }

    await prisma.commitment.update({
      where: { id: commitment.id },
      data: { deletedAt: new Date() },
    });

    return noContent();
  });
}
