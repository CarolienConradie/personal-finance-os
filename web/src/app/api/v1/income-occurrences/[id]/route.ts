import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { fromDateKey } from "@/lib/dates";
import { handle, json, ValidationError } from "@/lib/finance/http";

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
      expectedDate?: Date;
      scheduledDate?: Date;
      expectedAmountMinor?: bigint;
      status?: string;
    } = {};

    if (payload.expected_date !== undefined) {
      const raw = String(payload.expected_date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        throw new ValidationError("expected_date must be YYYY-MM-DD.");
      }
      data.expectedDate = fromDateKey(raw);
    }

    if (payload.expected_amount_minor !== undefined) {
      const amount = BigInt(Number(payload.expected_amount_minor));
      data.expectedAmountMinor = amount;
    }

    if (payload.status !== undefined) {
      const status = String(payload.status);
      if (!["expected", "received", "skipped"].includes(status)) {
        throw new ValidationError("status must be expected, received, or skipped.");
      }
      data.status = status;
    }

    if (Object.keys(data).length === 0) {
      throw new ValidationError("No fields to update.");
    }

    const existing = await prisma.incomeOccurrence.findUnique({
      where: { id: occurrenceId },
    });
    if (!existing) {
      return json({ message: "Income occurrence not found." }, 404);
    }

    // Remember the date the schedule gave this pay before it moves, or the next forecast
    // takes the moved pay for one the schedule no longer expects and puts the old date back.
    if (data.expectedDate && data.expectedDate.getTime() !== existing.expectedDate.getTime()) {
      data.scheduledDate = existing.scheduledDate ?? existing.expectedDate;
    }

    const updated = await prisma.incomeOccurrence.update({
      where: { id: occurrenceId },
      data,
    });

    return json({
      data: {
        id: updated.id,
        income_source_id: updated.incomeSourceId,
        expected_date: updated.expectedDate.toISOString().slice(0, 10),
        expected_amount_minor: Number(updated.expectedAmountMinor),
        actual_date: updated.actualDate ? updated.actualDate.toISOString().slice(0, 10) : null,
        actual_amount_minor: updated.actualAmountMinor === null ? null : Number(updated.actualAmountMinor),
        status: updated.status,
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

    const existing = await prisma.incomeOccurrence.findUnique({
      where: { id: occurrenceId },
    });
    if (!existing) {
      return json({ message: "Income occurrence not found." }, 404);
    }

    await prisma.incomeOccurrence.delete({ where: { id: occurrenceId } });
    return json({ data: { deleted: true } });
  });
}
