import { connection, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handle, noContent, ValidationError } from "@/lib/finance/http";
import { deletePrivateFile } from "@/lib/finance/mutations";
import { serializeImportBatch } from "@/lib/finance/serialize";

function batchId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Import not found.", 404);
  }

  return parsed;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

  return NextResponse.json({ data: serializeImportBatch(batch) });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const batchIdValue = batchId(id);
    const batch = await prisma.importBatch.findUnique({
      where: { id: batchIdValue },
      select: { id: true, storedPath: true },
    });

    if (!batch) {
      throw new ValidationError("Import not found.", 404);
    }

    // Transactions already imported are kept, as the screen promises. They must be
    // unlinked first: deleting an import also deletes any transaction still tied to it.
    await prisma.$transaction(async (tx) => {
      await tx.transaction.updateMany({
        where: { importBatchId: batch.id },
        data: { importBatchId: null },
      });
      await tx.importBatch.delete({ where: { id: batch.id } });
    });
    await deletePrivateFile(batch.storedPath);

    return noContent();
  });
}
