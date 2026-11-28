import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { endOfMonth, startOfDay, startOfMonth } from "@/lib/dates";
import { getLegacyBudget } from "@/lib/legacy/budgets";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  isRecord,
  parseDate,
  parseInteger,
  parseString,
  readObject,
} from "@/lib/legacy/mutation-input";

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

interface BudgetLineInput {
  categoryId: number;
  plannedMinor: number;
}

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const periodStartValue = has(body, "period_start")
      ? (parseDate(body.period_start, "period_start", { nullable: true }) as Date | null)
      : null;
    const periodStart = periodStartValue
      ? startOfMonth(periodStartValue)
      : startOfMonth(startOfDay(new Date()));
    const periodEnd = endOfMonth(periodStart);
    const nameValue = has(body, "name")
      ? (parseString(body.name, "name", { nullable: true, max: 120 }) as string | null)
      : null;
    const notes = parseString(body.notes, "notes", {
      nullable: true,
      max: 2000,
    });

    if (!Array.isArray(body.lines) || body.lines.length === 0) {
      throw new InputError("The lines field is required.");
    }

    const lines: BudgetLineInput[] = body.lines.map((line, index) => {
      if (!isRecord(line)) {
        throw new InputError(`The lines.${index} field must be an array.`);
      }

      const categoryId = parseInteger(line.category_id, `lines.${index}.category_id`, {
        required: true,
        min: 1,
      }) as number;
      const plannedMinor = parseInteger(line.planned_minor, `lines.${index}.planned_minor`, {
        required: true,
        min: 0,
      }) as number;
      return { categoryId, plannedMinor };
    });

    const categoryIds = [...new Set(lines.map((line) => line.categoryId))];

    if (categoryIds.length !== lines.length) {
      throw new InputError("The lines field has a duplicate value.");
    }

    const categories = await prisma.category.findMany({
      where: { id: { in: categoryIds } },
      select: { id: true, parentId: true, type: true },
    });
    const validCategoryCount = categories.filter(
      (category) => category.parentId === null && category.type === "expense",
    ).length;

    if (validCategoryCount !== categoryIds.length) {
      throw new InputError("Budget envelopes must use root expense categories.");
    }

    const name = nameValue && nameValue.length > 0
      ? nameValue
      : `Monthly plan — ${monthNames[periodStart.getUTCMonth()]} ${periodStart.getUTCFullYear()}`;

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.budget.findUnique({
        where: { periodStart },
      });
      const created = !existing;
      const attributes = {
        periodEnd,
        name,
        notes: notes ?? null,
        isActive: true,
      };
      const budget = existing
        ? await tx.budget.update({
            where: { id: existing.id },
            data: attributes,
          })
        : await tx.budget.create({
            data: { periodStart, ...attributes },
          });

      await tx.budgetLine.deleteMany({
        where: {
          budgetId: budget.id,
          categoryId: { notIn: categoryIds },
        },
      });

      for (const line of lines) {
        await tx.budgetLine.upsert({
          where: {
            budgetId_categoryId: {
              budgetId: budget.id,
              categoryId: line.categoryId,
            },
          },
          update: {
            plannedMinor: BigInt(line.plannedMinor),
          },
          create: {
            budgetId: budget.id,
            categoryId: line.categoryId,
            plannedMinor: BigInt(line.plannedMinor),
          },
        });
      }

      return { budget, created };
    });

    const budget = await getLegacyBudget(periodStart);

    if (!budget) {
      throw new Error("Budget summary unavailable.");
    }

    return dataResponse(budget, result.created ? 201 : 200);
  } catch (error) {
    return errorResponse(error);
  }
}
