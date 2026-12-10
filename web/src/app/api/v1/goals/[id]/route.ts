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
  nullableDate,
  nullableInt,
  nullableString,
  optionalEnum,
  readJsonObject,
  requiredInt,
  requiredString,
  ValidationError,
} from "@/lib/finance/http";
import { accountBalanceMinor } from "@/lib/finance/mutations";
import { serializeGoal } from "@/lib/finance/serialize";

const statuses = ["active", "completed", "paused"] as const;

function goalId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Goal not found.", 404);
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
    const goalIdValue = goalId(id);
    const goal = await prisma.goal.findFirst({
      where: { id: goalIdValue, deletedAt: null },
      include: { account: true, category: true },
    });

    if (!goal) {
      throw new ValidationError("Goal not found.", 404);
    }

    const body = await readJsonObject(request);
    const data: Prisma.GoalUncheckedUpdateInput = {};

    if (hasKey(body, "name")) {
      data.name = requiredString(body.name, "name", 120);
    }

    if (hasKey(body, "account_id")) {
      const accountId = nullableInt(body.account_id, "account_id");
      await ensureAccountExists(accountId ?? null);
      data.accountId = accountId ?? null;
    }

    if (hasKey(body, "category_id")) {
      const categoryId = nullableInt(body.category_id, "category_id");
      await ensureCategoryExists(categoryId ?? null);
      data.categoryId = categoryId ?? null;
    }

    if (hasKey(body, "target_minor")) {
      data.targetMinor = BigInt(requiredInt(body.target_minor, "target_minor", 1));
    }

    if (hasKey(body, "current_minor")) {
      data.currentMinor = BigInt(requiredInt(body.current_minor, "current_minor", 0));
    }

    if (hasKey(body, "target_date")) {
      data.targetDate = nullableDate(body.target_date, "target_date") ?? null;
    }

    if (hasKey(body, "monthly_contribution_minor")) {
      data.monthlyContributionMinor = BigInt(
        requiredInt(body.monthly_contribution_minor, "monthly_contribution_minor", 0),
      );
    }

    if (hasKey(body, "priority")) {
      data.priority = requiredInt(body.priority, "priority", 1, 5);
    }

    if (hasKey(body, "status")) {
      data.status = optionalEnum(body.status, "status", statuses) ?? goal.status;
    }

    if (hasKey(body, "sort_order")) {
      data.sortOrder = requiredInt(body.sort_order, "sort_order", 0);
    }

    if (hasKey(body, "notes")) {
      data.notes = nullableString(body.notes, "notes", 2000) ?? null;
    }

    const accountId = hasKey(body, "account_id")
      ? (data.accountId as number | null)
      : goal.accountId;
    let accountBalance: bigint | null = null;

    if (accountId !== null) {
      accountBalance = await accountBalanceMinor(accountId);
      data.currentMinor = accountBalance;
    }

    const updated = await prisma.goal.update({
      where: { id: goal.id },
      data,
      include: { account: true, category: true },
    });

    return json({ data: serializeGoal(updated, accountBalance) });
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const goalIdValue = goalId(id);
    const goal = await prisma.goal.findFirst({
      where: { id: goalIdValue, deletedAt: null },
      select: { id: true },
    });

    if (!goal) {
      throw new ValidationError("Goal not found.", 404);
    }

    await prisma.goal.update({
      where: { id: goal.id },
      data: { deletedAt: new Date() },
    });

    return noContent();
  });
}
