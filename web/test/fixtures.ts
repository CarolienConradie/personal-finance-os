import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

/** An everyday bank account to import into. */
export async function createAccount(name = "Everyday account") {
  return prisma.account.create({
    data: { name, type: "bank", currency: "ZAR", createdAt: new Date() },
  });
}

export function csvFile(lines: string[], name = "statement.csv"): File {
  return new File([lines.join("\n")], name, { type: "text/csv" });
}

/** Uploads a statement through the import route, as the import screen does. */
export async function uploadStatement(accountId: number, file: File) {
  const { POST } = await import("@/app/api/v1/imports/route");
  const form = new FormData();
  form.set("file", file);
  form.set("account_id", String(accountId));
  const response = await POST(new NextRequest("http://localhost/api/v1/imports", { method: "POST", body: form }));
  if (response.status !== 201) {
    throw new Error(`Upload failed with ${response.status}: ${await response.text()}`);
  }
  const { data } = (await response.json()) as { data: { id: number } };
  const rows = await prisma.importRow.findMany({ where: { importBatchId: data.id }, orderBy: { id: "asc" } });
  return { batchId: data.id, rows };
}

/** Commits every row that is ready for review, as the review screen's import button does. */
export async function commitReadyRows(batchId: number) {
  const { POST } = await import("@/app/api/v1/imports/[id]/commit/route");
  const rows = await prisma.importRow.findMany({
    where: { importBatchId: batchId, status: "ready" },
    orderBy: { id: "asc" },
  });
  const body = {
    rows: rows.map((row) => {
      const rawData = row.rawData as Record<string, unknown>;
      return {
        id: row.id,
        occurred_on: row.parsedDate?.toISOString().slice(0, 10),
        description: row.parsedDescription,
        reference: row.parsedReference,
        amount_minor: Number(row.parsedAmountMinor),
        type: rawData.suggested_type,
        category_id: null,
      };
    }),
  };
  const response = await POST(
    new NextRequest(`http://localhost/api/v1/imports/${batchId}/commit`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ id: String(batchId) }) },
  );
  if (response.status !== 200) {
    throw new Error(`Commit failed with ${response.status}: ${await response.text()}`);
  }
  return response.json();
}
