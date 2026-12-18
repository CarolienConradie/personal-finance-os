import { connection } from "next/server";
import { prisma } from "@/lib/db";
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
  requiredDate,
  requiredInt,
  ValidationError,
} from "@/lib/finance/http";
import { nextExpectedDate } from "@/lib/finance/mutations";
import { serializePayslip } from "@/lib/finance/serialize";

const incomeKinds = ["salary", "freelance", "bonus", "interest", "other"] as const;

function payslipId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Payslip not found.", 404);
  }

  return parsed;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const payslipIdValue = payslipId(id);
    const payslip = await prisma.payslip.findUnique({
      where: { id: payslipIdValue },
      include: { incomeSource: true },
    });

    if (!payslip) {
      throw new ValidationError("Payslip not found.", 404);
    }

    const body = await readJsonObject(request);

    const nameValue = nullableString(body.name, "name", 120);
    const employerValue = nullableString(body.employer, "employer", 120);
    const kind = optionalEnum(body.kind, "kind", incomeKinds) ?? "salary";
    const netMinor = requiredInt(body.net_minor, "net_minor", 1);
    const grossMinor = nullableInt(body.gross_minor, "gross_minor", 0);
    const payeMinor = nullableInt(body.paye_minor, "paye_minor", 0);
    const uifMinor = nullableInt(body.uif_minor, "uif_minor", 0);
    const deductionsMinor = nullableInt(body.deductions_minor, "deductions_minor", 0);
    const payDate = requiredDate(body.pay_date, "pay_date");
    const periodStart = nullableDate(body.period_start, "period_start");
    const periodEnd = nullableDate(body.period_end, "period_end");
    const accountId = nullableInt(body.account_id, "account_id");
    const categoryIdValue = nullableInt(body.category_id, "category_id");
    // Lets a payslip update an income you already have instead of adding another one.
    const targetSourceId = nullableInt(body.income_source_id, "income_source_id");

    await ensureAccountExists(accountId ?? null);
    await ensureCategoryExists(categoryIdValue ?? null);

    const expectedDay = payDate.getUTCDate();
    const nextExpected = nextExpectedDate(expectedDay);
    const employer = employerValue === undefined || employerValue === null
      ? payslip.employer
      : employerValue;
    const name = nameValue ? nameValue : (employer ? `${employer} salary` : "Salary");
    // Each kind of pay has a category of its own, "income.salary" and so on. This used
    // to look for "salary", which no category is called, so every income saved from a
    // payslip had no category, and payday could not tell it was the salary.
    const defaultCategory = categoryIdValue === null || categoryIdValue === undefined
      ? await prisma.category.findFirst({
          where: { type: "income", slug: `income.${kind}` },
          select: { id: true },
        })
      : null;
    const categoryId = categoryIdValue ?? defaultCategory?.id ?? null;
    const setting = await prisma.setting.findFirst({ select: { currency: true } });
    const currency = setting?.currency ?? "ZAR";
    const notes = `Read from ${payslip.originalFilename}`;

    const updated = await prisma.$transaction(async (tx) => {
      const sourceData = {
        name,
        kind,
        grossAmountMinor: grossMinor === null || grossMinor === undefined
          ? null
          : BigInt(grossMinor),
        netAmountMinor: BigInt(netMinor),
        currency,
        frequency: "monthly",
        expectedDay,
        nextExpectedDate: nextExpected,
        startDate: periodStart ?? null,
        accountId: accountId ?? null,
        categoryId,
        isActive: true,
        notes,
        metadata: { payslip_id: payslip.id },
      };

      // Update the income the caller picked, else the one this payslip already feeds,
      // else one that is plainly the same job. Every payslip used to create another
      // income source, so applying October's and November's left two "Acme salary"
      // entries side by side, each with its own pay day and each counted as income.
      const alreadyChosen = targetSourceId ?? payslip.incomeSource?.id ?? null;
      const sameJob = alreadyChosen !== null
        ? null
        : await tx.incomeSource.findFirst({
            where: {
              isActive: true,
              kind,
              // Same name, or the same kind of pay landing in the same account.
              OR: [
                { name: { equals: name, mode: "insensitive" } },
                ...(accountId ? [{ accountId }] : []),
              ],
            },
            orderBy: { id: "asc" },
            select: { id: true },
          });

      const existingSourceId = alreadyChosen ?? sameJob?.id ?? null;

      if (existingSourceId !== null) {
        const target = await tx.incomeSource.findUnique({
          where: { id: existingSourceId },
          select: { id: true },
        });

        if (!target) {
          throw new ValidationError("The selected income source no longer exists.");
        }
      }

      const source = existingSourceId !== null
        ? await tx.incomeSource.update({
            where: { id: existingSourceId },
            data: sourceData,
          })
        : await tx.incomeSource.create({
            data: { ...sourceData, createdAt: new Date() },
          });

      // The pay day may have moved, so clear expected pays the old schedule left
      // behind. Anything already received, or tied to a transaction, stays put.
      await tx.incomeOccurrence.deleteMany({
        where: {
          incomeSourceId: source.id,
          status: "expected",
          transactionId: null,
          expectedDate: { gt: new Date() },
        },
      });

      await tx.incomeOccurrence.upsert({
        where: {
          incomeSourceId_expectedDate: {
            incomeSourceId: source.id,
            expectedDate: nextExpected,
          },
        },
        update: {
          expectedAmountMinor: BigInt(netMinor),
          status: "expected",
        },
        create: {
          incomeSourceId: source.id,
          expectedDate: nextExpected,
          expectedAmountMinor: BigInt(netMinor),
          status: "expected",
          createdAt: new Date(),
        },
      });

      return tx.payslip.update({
        where: { id: payslip.id },
        data: {
          employer,
          grossMinor: grossMinor === null || grossMinor === undefined
            ? null
            : BigInt(grossMinor),
          netMinor: BigInt(netMinor),
          payeMinor: payeMinor === null || payeMinor === undefined
            ? null
            : BigInt(payeMinor),
          uifMinor: uifMinor === null || uifMinor === undefined
            ? null
            : BigInt(uifMinor),
          deductionsMinor: deductionsMinor === null || deductionsMinor === undefined
            ? null
            : BigInt(deductionsMinor),
          payDate,
          periodStart: periodStart ?? null,
          periodEnd: periodEnd ?? null,
          parseStatus: "confirmed",
          incomeSourceId: source.id,
        },
        include: { incomeSource: true },
      });
    });

    return json({ data: serializePayslip(updated) });
  });
}
