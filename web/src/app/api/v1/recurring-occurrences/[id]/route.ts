import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { fromDateKey } from "@/lib/dates";
import { handle, json, ValidationError } from "@/lib/finance/http";
import { findObligationTransaction } from "@/lib/finance/mutations";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const occurrenceId = Number(id);

    if (!Number.isInteger(occurrenceId)) {
      throw new ValidationError("Invalid occurrence id.");
    }

    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON body.");
    });

    const payload = body as Record<string, unknown>;
    const data: {
      status?: string;
      paidAt?: Date | null;
      dueDate?: Date;
      scheduledDate?: Date;
      amountMinor?: bigint;
      notes?: string | null;
      transactionId?: number | null;
    } = {};

    if (payload.status !== undefined) {
      const status = String(payload.status);
      if (!["scheduled", "paid", "skipped"].includes(status)) {
        throw new ValidationError("status must be scheduled, paid, or skipped.");
      }
      data.status = status;
      if (status === "paid") {
        data.paidAt = new Date();
      } else if (status === "scheduled" || status === "skipped") {
        data.paidAt = null;
      }
    }

    if (payload.due_date !== undefined) {
      const raw = String(payload.due_date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        throw new ValidationError("due_date must be YYYY-MM-DD.");
      }
      data.dueDate = fromDateKey(raw);
    }

    if (payload.amount_minor !== undefined) {
      data.amountMinor = BigInt(Number(payload.amount_minor));
    }

    if (payload.notes !== undefined) {
      data.notes = payload.notes === null ? null : String(payload.notes).slice(0, 500);
    }

    if (payload.transaction_id !== undefined) {
      if (payload.transaction_id === null) {
        data.transactionId = null;
      } else {
        const txId = Number(payload.transaction_id);
        if (!Number.isInteger(txId)) throw new ValidationError("transaction_id must be an integer.");
        data.transactionId = txId;
      }
    }

    if (Object.keys(data).length === 0) {
      throw new ValidationError("No fields to update.");
    }

    const existing = await prisma.recurringOccurrence.findUnique({
      where: { id: occurrenceId },
      include: { recurringPayment: { select: { name: true, accountId: true } } },
    });
    if (!existing) {
      return json({ message: "Recurring occurrence not found." }, 404);
    }

    // Remember the date the schedule gave this payment before it moves, or the next
    // forecast finds that date empty and schedules the payment there a second time.
    if (data.dueDate && data.dueDate.getTime() !== existing.dueDate.getTime()) {
      data.scheduledDate = existing.scheduledDate ?? existing.dueDate;
    }

    // Marking something paid should attach the bank line that paid it, so the forecast
    // accuracy panel reports it as matched instead of as unplanned spending.
    if (data.status === "paid" && data.transactionId === undefined && existing.transactionId === null) {
      data.transactionId = await findObligationTransaction({
        accountId: existing.recurringPayment.accountId,
        amountMinor: data.amountMinor ?? existing.amountMinor,
        dueDate: data.dueDate ?? existing.dueDate,
        description: existing.recurringPayment.name,
      });
    }

    if (data.status === "scheduled" || data.status === "skipped") {
      data.transactionId = null;
    }

    const updated = await prisma.recurringOccurrence.update({
      where: { id: occurrenceId },
      data,
    });

    return json({
      data: {
        id: updated.id,
        recurring_payment_id: updated.recurringPaymentId,
        due_date: updated.dueDate.toISOString().slice(0, 10),
        amount_minor: Number(updated.amountMinor),
        status: updated.status,
        paid_at: updated.paidAt ? updated.paidAt.toISOString() : null,
        transaction_id: updated.transactionId,
        notes: updated.notes,
      },
    });
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const occurrenceId = Number(id);

    if (!Number.isInteger(occurrenceId)) {
      throw new ValidationError("Invalid occurrence id.");
    }

    const existing = await prisma.recurringOccurrence.findUnique({
      where: { id: occurrenceId },
    });
    if (!existing) {
      return json({ message: "Recurring occurrence not found." }, 404);
    }

    await prisma.recurringOccurrence.delete({ where: { id: occurrenceId } });
    return json({ data: { deleted: true } });
  });
}
