import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { startOfDay } from "@/lib/dates";
import { handle, json, noContent, ValidationError } from "@/lib/finance/http";
import { deletePrivateFile, nextExpectedDate, StoredFileMissingError } from "@/lib/finance/mutations";
import {
  failedPayslipParse,
  parseStoredPayslip,
  payslipDataFromParse,
} from "@/lib/finance/payslip-parser";
import { serializePayslip } from "@/lib/finance/serialize";

function payslipId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Payslip not found.", 404);
  }

  return parsed;
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const payslipIdValue = payslipId(id);
    const existing = await prisma.payslip.findUnique({
      where: { id: payslipIdValue },
      select: { id: true, storedPath: true, incomeSourceId: true, employer: true },
    });

    if (!existing) {
      throw new ValidationError("Payslip not found.", 404);
    }

    let parsed;

    try {
      parsed = await parseStoredPayslip(existing.storedPath);
    } catch (error) {
      if (error instanceof StoredFileMissingError) {
        throw new ValidationError(
          "The original file for this payslip is no longer stored. Upload it again to read it.",
          409,
        );
      }
      console.error("Payslip re-parse failed", { payslipId: existing.id, error });
      parsed = failedPayslipParse("Could not read text from this PDF. Check the file and try again.");
    }

    const data = payslipDataFromParse(parsed);

    const payslip = await prisma.$transaction(async (tx) => {
      if (
        existing.incomeSourceId !== null
        && parsed.status === "parsed"
        && parsed.netMinor !== null
        && parsed.payDate !== null
      ) {
        const netMinor = BigInt(parsed.netMinor);
        const expectedDay = parsed.payDate.getUTCDate();
        const nextExpected = nextExpectedDate(expectedDay);
        const source = await tx.incomeSource.findUnique({
          where: { id: existing.incomeSourceId },
        });

        if (source) {
          const derivedName = existing.employer ? `${existing.employer} salary` : "Salary";
          const shouldUpdateName = parsed.employer !== null
            && (source.name === derivedName || /Income Qty/i.test(source.name));

          await tx.incomeSource.update({
            where: { id: source.id },
            data: {
              ...(shouldUpdateName ? { name: `${parsed.employer} salary` } : {}),
              netAmountMinor: netMinor,
              grossAmountMinor: data.grossMinor,
              expectedDay,
              nextExpectedDate: nextExpected,
            },
          });
          await tx.incomeOccurrence.updateMany({
            where: {
              incomeSourceId: source.id,
              status: "expected",
              expectedDate: { gte: startOfDay(new Date()) },
            },
            data: { expectedAmountMinor: netMinor },
          });
          await tx.incomeOccurrence.upsert({
            where: {
              incomeSourceId_expectedDate: {
                incomeSourceId: source.id,
                expectedDate: nextExpected,
              },
            },
            update: { expectedAmountMinor: netMinor, status: "expected" },
            create: {
              incomeSourceId: source.id,
              expectedDate: nextExpected,
              expectedAmountMinor: netMinor,
              status: "expected",
              createdAt: new Date(),
            },
          });
        }
      }

      return tx.payslip.update({
        where: { id: existing.id },
        data,
        include: { incomeSource: true },
      });
    });

    return json({ data: serializePayslip(payslip) });
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const payslipIdValue = payslipId(id);
    const payslip = await prisma.payslip.findUnique({
      where: { id: payslipIdValue },
      select: { id: true, storedPath: true },
    });

    if (!payslip) {
      throw new ValidationError("Payslip not found.", 404);
    }

    await deletePrivateFile(payslip.storedPath);
    await prisma.payslip.delete({ where: { id: payslip.id } });

    return noContent();
  });
}
