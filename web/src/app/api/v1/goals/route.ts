import { connection, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getLegacyGoals } from "@/lib/legacy-dashboard";
import {
  ensureAccountExists,
  ensureCategoryExists,
  handle,
  json,
  nullableDate,
  nullableInt,
  nullableString,
  optionalEnum,
  readJsonObject,
  requiredInt,
  requiredString,
} from "@/lib/legacy/http";
import { accountBalanceMinor } from "@/lib/legacy/mutations";
import { serializeGoal } from "@/lib/legacy/serialize";

const statuses = ["active", "completed", "paused"] as const;

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacyGoals() });
}

export async function POST(request: Request) {
  return handle(async () => {
    await connection();
    const body = await readJsonObject(request);

    const name = requiredString(body.name, "name", 120);
    const targetMinor = requiredInt(body.target_minor, "target_minor", 1);
    const accountId = nullableInt(body.account_id, "account_id");
    const categoryId = nullableInt(body.category_id, "category_id");
    const currentMinor = body.current_minor === undefined
      ? undefined
      : requiredInt(body.current_minor, "current_minor", 0);
    const targetDate = nullableDate(body.target_date, "target_date");
    const monthlyContribution = body.monthly_contribution_minor === undefined
      ? undefined
      : requiredInt(body.monthly_contribution_minor, "monthly_contribution_minor", 0);
    const priority = body.priority === undefined
      ? undefined
      : requiredInt(body.priority, "priority", 1, 5);
    const status = optionalEnum(body.status, "status", statuses);
    const sortOrder = body.sort_order === undefined
      ? undefined
      : requiredInt(body.sort_order, "sort_order", 0);
    const notes = nullableString(body.notes, "notes", 2000);

    await ensureAccountExists(accountId ?? null);
    await ensureCategoryExists(categoryId ?? null);

    let current = BigInt(currentMinor ?? 0);
    let accountBalance: bigint | null = null;

    if (accountId !== null && accountId !== undefined) {
      accountBalance = await accountBalanceMinor(accountId);
      current = accountBalance;
    }

    const goal = await prisma.goal.create({
      data: {
        name,
        accountId: accountId ?? null,
        categoryId: categoryId ?? null,
        targetMinor: BigInt(targetMinor),
        currentMinor: current,
        targetDate: targetDate ?? null,
        monthlyContributionMinor: BigInt(monthlyContribution ?? 0),
        priority: priority ?? 3,
        status: status ?? "active",
        sortOrder: sortOrder ?? 0,
        notes: notes ?? null,
        createdAt: new Date(),
      },
      include: { account: true, category: true },
    });

    return json({ data: serializeGoal(goal, accountBalance) }, 201);
  });
}
