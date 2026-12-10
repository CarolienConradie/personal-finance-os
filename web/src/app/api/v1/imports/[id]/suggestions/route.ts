import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { suggestCategories } from "@/lib/finance/category-suggester";
import { handle, json, ValidationError } from "@/lib/finance/http";
import { asRecord, serializeImportBatch } from "@/lib/finance/serialize";

function batchId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Import not found.", 404);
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
    const batch = await prisma.importBatch.findUnique({
      where: { id: batchId(id) },
      include: {
        account: true,
        rows: { orderBy: { id: "asc" } },
      },
    });

    if (!batch) {
      throw new ValidationError("Import not found.", 404);
    }

    const suggestions = await suggestCategories(
      batch.rows.map((row) => {
        const rawData = asRecord(row.rawData);
        const storedType = typeof rawData.suggested_type === "string" ? rawData.suggested_type : null;
        const originalDescription = typeof rawData.line === "string"
          ? rawData.line
          : Array.isArray(rawData.row)
            ? rawData.row.map((value) => String(value)).join(" | ")
            : null;

        return {
          description: row.parsedDescription ?? originalDescription ?? "",
          originalDescription,
          type: storedType ?? ((row.parsedAmountMinor ?? 0n) >= 0n ? "income" : "expense"),
          accountId: batch.accountId,
        };
      }),
    );

    await prisma.$transaction(async (tx) => {
      for (const [index, row] of batch.rows.entries()) {
        const rawData = asRecord(row.rawData);
        const categoryId = suggestions[index] ?? null;
        await tx.importRow.update({
          where: { id: row.id },
          data: {
            rawData: {
              ...rawData,
              suggested_category_id: categoryId,
            },
          },
        });

        if (row.transactionId !== null && categoryId !== null) {
          await tx.transaction.updateMany({
            where: { id: row.transactionId, categoryId: null },
            data: { categoryId },
          });
        }
      }
    });

    const updated = await prisma.importBatch.findUnique({
      where: { id: batch.id },
      include: {
        account: true,
        rows: { orderBy: { id: "asc" } },
      },
    });

    return json({ data: serializeImportBatch(updated ?? batch) });
  });
}
