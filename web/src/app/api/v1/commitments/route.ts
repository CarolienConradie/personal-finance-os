import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { startOfDay } from "@/lib/dates";
import type { Commitment } from "@/lib/finance/api";
import {
  ensureAccountExists,
  ensureCategoryExists,
  handle,
  json,
  nullableInt,
  nullableString,
  optionalEnum,
  readJsonObject,
  requiredDate,
  requiredInt,
  requiredString,
  ValidationError,
} from "@/lib/finance/http";
import { serializeCommitment } from "@/lib/finance/serialize";
import {
  toDateString,
  toIsoString,
  toMoney,
} from "@/lib/finance/serializers";

const statuses = ["unpaid", "paid", "cancelled"] as const;

export async function POST(request: Request) {
  return handle(async () => {
    await connection();
    const body = await readJsonObject(request);

    const description = requiredString(body.description, "description", 120);
    const amountMinor = requiredInt(body.amount_minor, "amount_minor", 1);
    const accountId = requiredInt(body.account_id, "account_id");
    const categoryId = nullableInt(body.category_id, "category_id");
    const transferToAccountId = nullableInt(
      body.transfer_to_account_id,
      "transfer_to_account_id",
    );
    const dueDate = requiredDate(body.due_date, "due_date");
    const status = optionalEnum(body.status, "status", statuses) ?? "unpaid";
    const reminderDaysBefore = nullableInt(
      body.reminder_days_before,
      "reminder_days_before",
      0,
      365,
    );
    const notes = nullableString(body.notes, "notes", 500);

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

    const commitment = await prisma.commitment.create({
      data: {
        description,
        amountMinor: BigInt(amountMinor),
        accountId,
        categoryId: categoryId ?? null,
        transferToAccountId: transferToAccountId ?? null,
        dueDate,
        status,
        reminderDaysBefore: reminderDaysBefore ?? 3,
        notes: notes ?? null,
        createdAt: new Date(),
      },
      include: { account: true, category: true },
    });

    return json({ data: serializeCommitment(commitment) }, 201);
  });
}

export async function GET(request: NextRequest) {
  await connection();

  const status = request.nextUrl.searchParams.get("status") ?? "unpaid";
  const today = startOfDay(new Date());

  const commitments = await prisma.commitment.findMany({
    where: {
      deletedAt: null,
      ...(status === "all" ? {} : { status }),
    },
    include: {
      account: true,
      category: true,
    },
    orderBy: { dueDate: "asc" },
  });

  const data: Commitment[] = commitments.map((commitment) => ({
    id: commitment.id,
    description: commitment.description,
    amount_minor: toMoney(commitment.amountMinor),
    currency: commitment.currency,
    due_date: toDateString(commitment.dueDate) ?? "",
    status: commitment.status,
    recurrence: commitment.recurrence,
    reminder_days_before: commitment.reminderDaysBefore,
    account_id: commitment.accountId,
    category_id: commitment.categoryId,
    transfer_to_account_id: commitment.transferToAccountId,
    paid_at: toIsoString(commitment.paidAt),
    is_transfer: commitment.transferToAccountId !== null,
    notes: commitment.notes,
    account: commitment.account
      ? { id: commitment.account.id, name: commitment.account.name }
      : null,
    category: commitment.category
      ? {
          id: commitment.category.id,
          name: commitment.category.name,
          color: commitment.category.color ?? "",
        }
      : null,
  }));

  const unpaid = commitments.filter((commitment) => commitment.status === "unpaid");

  const summary = {
    unpaid_count: unpaid.length,
    unpaid_minor: unpaid.reduce(
      (total, commitment) => total + toMoney(commitment.amountMinor),
      0,
    ),
    overdue_count: unpaid.filter((commitment) => commitment.dueDate < today).length,
  };

  return NextResponse.json({ data, summary });
}
