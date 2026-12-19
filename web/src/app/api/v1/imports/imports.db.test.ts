import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { commitReadyRows, createAccount, csvFile, uploadStatement } from "../../../../../test/fixtures";

describe("importing a statement", () => {
  it("reviews, commits, and skips the same lines on a second upload", async () => {
    const account = await createAccount();
    const statement = csvFile([
      "Date,Description,Amount",
      "2026-11-03,CORNER COFFEE,-65.00",
      "2026-11-05,SALARY ACME,42000.00",
    ]);

    const first = await uploadStatement(account.id, statement);
    expect(first.rows.map((row) => row.status)).toEqual(["ready", "ready"]);
    await commitReadyRows(first.batchId);

    const transactions = await prisma.transaction.findMany({ where: { accountId: account.id }, orderBy: { id: "asc" } });
    expect(transactions.map((t) => [t.description, Number(t.amountMinor)])).toEqual([
      ["CORNER COFFEE", -6500],
      ["SALARY ACME", 4200000],
    ]);

    const again = await uploadStatement(account.id, statement);
    expect(again.rows.map((row) => row.status)).toEqual(["duplicate", "duplicate"]);
  });

  it("only treats lines near the same date as duplicates", async () => {
    const account = await createAccount();
    await commitReadyRows((await uploadStatement(account.id, csvFile([
      "Date,Description,Amount",
      "2026-10-03,CORNER COFFEE,-65.00",
    ]))).batchId);

    // The same coffee a month later is a new purchase, not a duplicate.
    const later = await uploadStatement(account.id, csvFile([
      "Date,Description,Amount",
      "2026-11-03,CORNER COFFEE,-65.00",
    ]));
    expect(later.rows.map((row) => row.status)).toEqual(["ready"]);
  });

  it("still finds a duplicate whose date was changed after it was imported", async () => {
    const account = await createAccount();
    const statement = csvFile(["Date,Description,Amount", "2026-11-03,HARDWARE STORE,-410.00"]);
    await commitReadyRows((await uploadStatement(account.id, statement)).batchId);

    // Moved well outside the lookup window; its dedupe hash still names the old date.
    await prisma.transaction.updateMany({
      where: { accountId: account.id },
      data: { occurredOn: new Date("2026-01-20T00:00:00Z") },
    });
    await prisma.importRow.updateMany({ data: { parsedDate: new Date("2026-01-20T00:00:00Z") } });

    const again = await uploadStatement(account.id, statement);
    expect(again.rows.map((row) => row.status)).toEqual(["duplicate"]);
  });

  it("settles the pending charge from the same merchant, not the first of that amount", async () => {
    const account = await createAccount("Credit card");
    const pending = await uploadStatement(account.id, csvFile([
      "Date,Description,Amount,Status",
      "2026-11-10,BOOKSHOP LTD,-50.00,Pending",
      "2026-11-11,PARKING GARAGE,-50.00,Pending",
    ]));
    await commitReadyRows(pending.batchId);
    const [bookshop, parking] = await prisma.transaction.findMany({
      where: { accountId: account.id, status: "pending" },
      orderBy: { occurredOn: "asc" },
    });

    const posted = await uploadStatement(account.id, csvFile([
      "Date,Description,Amount",
      "2026-11-12,PARKING GARAGE CPT,-50.00",
    ]));
    await commitReadyRows(posted.batchId);

    const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: posted.batchId } });
    expect(batch.metadata).toMatchObject({ pending_settled: 1 });
    const after = await prisma.transaction.findMany({ where: { accountId: account.id }, orderBy: { id: "asc" } });
    expect(after).toHaveLength(2);
    expect(after.find((t) => t.id === parking!.id)).toMatchObject({ status: "posted", description: "PARKING GARAGE CPT" });
    expect(after.find((t) => t.id === bookshop!.id)).toMatchObject({ status: "pending", description: "BOOKSHOP LTD" });
  });

  it("keeps the uploaded statement in the database", async () => {
    const account = await createAccount();
    const { batchId } = await uploadStatement(account.id, csvFile(["Date,Description,Amount", "2026-11-03,CORNER COFFEE,-65.00"]));
    const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });
    const stored = await prisma.storedFile.findUniqueOrThrow({ where: { path: batch.storedPath } });
    expect(Buffer.from(stored.bytes).toString("utf8")).toContain("CORNER COFFEE");
  });
});

async function removeImport(batchId: number) {
  const { DELETE } = await import("./[id]/route");
  return DELETE(new Request(`http://localhost/api/v1/imports/${batchId}`, { method: "DELETE" }), {
    params: Promise.resolve({ id: String(batchId) }),
  });
}

describe("removing an import", () => {
  it("keeps its transactions, and still knows them if the statement comes back", async () => {
    const account = await createAccount();
    const statement = csvFile([
      "Date,Description,Amount",
      "2026-11-03,CORNER COFFEE,-65.00",
      "2026-11-05,SALARY ACME,42000.00",
    ]);
    const { batchId } = await uploadStatement(account.id, statement);
    await commitReadyRows(batchId);
    const { storedPath } = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });

    expect((await removeImport(batchId)).status).toBe(204);

    const kept = await prisma.transaction.findMany({ where: { accountId: account.id }, orderBy: { id: "asc" } });
    expect(kept.map((t) => [t.description, Number(t.amountMinor), t.importBatchId, t.deletedAt])).toEqual([
      ["CORNER COFFEE", -6500, null, null],
      ["SALARY ACME", 4200000, null, null],
    ]);
    expect(await prisma.importBatch.count()).toBe(0);
    expect(await prisma.importRow.count()).toBe(0);
    expect(await prisma.storedFile.count({ where: { path: storedPath } })).toBe(0);

    const again = await uploadStatement(account.id, statement);
    expect(again.rows.map((row) => row.status)).toEqual(["duplicate", "duplicate"]);
  });

  it("keeps a charge from an earlier import that the removed one settled", async () => {
    const account = await createAccount("Credit card");
    const pending = await uploadStatement(account.id, csvFile([
      "Date,Description,Amount,Status",
      "2026-11-11,PARKING GARAGE,-50.00,Pending",
    ]));
    await commitReadyRows(pending.batchId);
    const posted = await uploadStatement(account.id, csvFile([
      "Date,Description,Amount",
      "2026-11-12,PARKING GARAGE CPT,-50.00",
    ]));
    await commitReadyRows(posted.batchId);

    await removeImport(posted.batchId);

    const kept = await prisma.transaction.findMany({ where: { accountId: account.id } });
    expect(kept.map((t) => [t.description, t.status])).toEqual([["PARKING GARAGE CPT", "posted"]]);
  });
});
