import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { dateKey } from "@/lib/dates";
import { suggestCategories } from "@/lib/legacy/category-suggester";
import {
  ensureCategoryExists,
  handle,
  json,
  nullableInt,
  nullableString,
  readJsonObject,
  requiredDate,
  requiredInt,
  requiredString,
  ValidationError,
} from "@/lib/legacy/http";
import {
  asRecord,
  serializeImportBatch,
} from "@/lib/legacy/serialize";
import {
  dedupeHash,
  duplicateKey,
  exactKey,
  limitString,
} from "@/lib/legacy/mutations";

const transactionTypes = ["income", "expense", "transfer", "interest", "fee"] as const;
const directions = ["credit", "debit"] as const;

type CommitRow = {
  id: number;
  occurredOn: Date;
  description: string;
  reference: string | null;
  amountMinor: number;
  type: string;
  direction: string | undefined;
  categoryId: number | null;
};

function batchId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Import not found.", 404);
  }

  return parsed;
}

function requiredEnum(value: unknown, field: string, allowed: readonly string[]): string {
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new ValidationError(`The selected ${field} is invalid.`);
  }

  return value;
}

function validateRows(value: unknown): CommitRow[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ValidationError("The rows field is required.");
  }

  return value.map((item, index) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw new ValidationError(`The rows.${index} field must be an object.`);
    }

    const row = item as Record<string, unknown>;
    const amountMinor = requiredInt(row.amount_minor, `rows.${index}.amount_minor`);

    if (amountMinor === 0) {
      throw new ValidationError(`The rows.${index}.amount_minor field is invalid.`);
    }

    return {
      id: requiredInt(row.id, `rows.${index}.id`),
      occurredOn: requiredDate(row.occurred_on, `rows.${index}.occurred_on`),
      description: requiredString(row.description, `rows.${index}.description`, 255),
      reference: nullableString(row.reference, `rows.${index}.reference`, 255) ?? null,
      amountMinor,
      type: requiredEnum(row.type, "rows.type", transactionTypes),
      direction: row.direction === undefined
        ? undefined
        : requiredEnum(row.direction, "rows.direction", directions),
      categoryId: nullableInt(row.category_id, `rows.${index}.category_id`) ?? null,
    };
  });
}

function originalDescription(row: {
  parsedDescription: string | null;
  rawData: unknown;
}): string | null {
  const rawData = asRecord(row.rawData);
  const line = rawData.line;

  if (typeof line === "string" && line !== "") {
    return line;
  }

  const columns = rawData.row;

  if (Array.isArray(columns)) {
    const text = columns
      .map((value) => (typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : ""))
      .join(" | ");

    return limitString(text, 1000);
  }

  return row.parsedDescription;
}

function importStatus(row: { rawData: unknown }): string {
  const rawData = asRecord(row.rawData);

  if (typeof rawData.status === "string" && rawData.status.toLowerCase() === "pending") {
    return "pending";
  }

  const columns = rawData.row;
  if (
    Array.isArray(columns)
    && columns.some((value) =>
      typeof value === "string" && value.trim().toLowerCase() === "pending")
  ) {
    return "pending";
  }

  return "posted";
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const batchIdValue = batchId(id);
    const body = await readJsonObject(request);
    const rows = validateRows(body.rows);

    for (const row of rows) {
      await ensureCategoryExists(row.categoryId);
    }

    const batch = await prisma.importBatch.findUnique({
      where: { id: batchIdValue },
      include: { account: true },
    });

    if (!batch) {
      throw new ValidationError("Import not found.", 404);
    }

    if (batch.status !== "review") {
      throw new ValidationError("This import is no longer waiting for review.");
    }

    const result = await prisma.$transaction(async (tx) => {
      const ids = rows.map((row) => row.id);

      if (new Set(ids).size !== ids.length) {
        throw new ValidationError("One or more rows do not belong to this import.");
      }

      const importRows = await tx.importRow.findMany({
        where: { importBatchId: batch.id, id: { in: ids } },
      });
      const importRowsById = new Map(importRows.map((row) => [row.id, row]));

      if (importRowsById.size !== ids.length) {
        throw new ValidationError("One or more rows do not belong to this import.");
      }

      const suggestionInputs = rows
        .filter((row) => row.categoryId === null)
        .map((row) => {
          const importRow = importRowsById.get(row.id);
          const rawData = asRecord(importRow?.rawData);
          const storedSuggestion = rawData.suggested_category_id;

          return {
            row,
            importRow,
            storedSuggestion: typeof storedSuggestion === "number" ? storedSuggestion : null,
          };
        });
      const freshSuggestions = await suggestCategories(
        suggestionInputs
          .filter((item) => item.storedSuggestion === null)
          .map((item) => ({
            description: item.row.description,
            originalDescription: item.importRow ? originalDescription(item.importRow) : null,
            type: item.row.type,
            accountId: batch.accountId,
          })),
      );
      let freshIndex = 0;
      const resolvedRows = rows.map((row) => {
        if (row.categoryId !== null) return row;
        const suggestionInput = suggestionInputs.find((item) => item.row.id === row.id);
        const categoryId = suggestionInput?.storedSuggestion ?? freshSuggestions[freshIndex++] ?? null;

        return categoryId === null ? row : { ...row, categoryId };
      });
      await Promise.all(
        resolvedRows
          .map((row) => row.categoryId)
          .filter((id): id is number => id !== null)
          .map((id) => ensureCategoryExists(id)),
      );

      const account = batch.account;

      if (!account) {
        throw new ValidationError("Account not found.", 404);
      }

      const known = {
        hashes: new Set<string>(),
        exact: new Set<string>(),
        canonical: new Set<string>(),
      };

      const existingTransactions = await tx.transaction.findMany({
        where: { accountId: account.id, deletedAt: null },
        select: {
          occurredOn: true,
          description: true,
          amountMinor: true,
          dedupeHash: true,
        },
      });

      // A charge that was still pending on an earlier statement comes back on a later
      // one once it settles, often worded differently ("APPLE.COM/BILL ITUNES.COM IE"
      // then "APPLE.COM/BILL 199.99 ZAR"). Every dedupe key is built from the
      // description, so none of them catch it and the charge lands twice.
      const pendingTransactions = await tx.transaction.findMany({
        where: { accountId: account.id, deletedAt: null, status: "pending" },
        select: { id: true, occurredOn: true, amountMinor: true },
        orderBy: { occurredOn: "asc" },
      });
      const settledPendingIds = new Set<number>();

      for (const transaction of existingTransactions) {
        if (transaction.dedupeHash) {
          known.hashes.add(transaction.dedupeHash);
        }

        known.exact.add(
          exactKey(
            dateKey(transaction.occurredOn),
            Number(transaction.amountMinor),
            transaction.description,
          ),
        );
        known.canonical.add(
          duplicateKey(
            dateKey(transaction.occurredOn),
            Number(transaction.amountMinor),
            transaction.description,
          ),
        );
      }

      const existingRows = await tx.importRow.findMany({
        where: {
          status: { in: ["ready", "duplicate", "imported"] },
          batch: {
            accountId: account.id,
            status: { in: ["review", "imported"] },
            id: { not: batch.id },
          },
        },
        select: {
          parsedDate: true,
          parsedDescription: true,
          parsedAmountMinor: true,
          rawData: true,
        },
      });

      for (const row of existingRows) {
        if (!row.parsedDate) {
          continue;
        }

        const rawData = asRecord(row.rawData);
        const date = dateKey(row.parsedDate);
        const amount = Number(row.parsedAmountMinor ?? 0n);
        const description = row.parsedDescription ?? "";
        const hash = typeof rawData.dedupe_hash === "string"
          ? rawData.dedupe_hash
          : dedupeHash(account.id, date, amount, description);

        known.hashes.add(hash);
        known.exact.add(exactKey(date, amount, description));
        known.canonical.add(duplicateKey(date, amount, description));
      }

      const seen = new Set<string>();
      let imported = 0;
      let duplicatesSkipped = 0;
      let pendingSettled = 0;

      for (const data of resolvedRows) {
        const row = importRowsById.get(data.id);

        if (!row) {
          throw new ValidationError("One or more rows do not belong to this import.");
        }

        let amount = Math.abs(data.amountMinor);
        const direction = data.direction ?? (amount >= 0 ? "credit" : "debit");

        if (data.type === "expense" || data.type === "fee") {
          amount *= -1;
        } else if (data.type === "income" || data.type === "interest") {
          amount = Math.abs(amount);
        } else if (direction === "debit") {
          amount *= -1;
        }

        const description = limitString(data.description.trim(), 255);
        const occurredOn = dateKey(data.occurredOn);
        const hash = dedupeHash(account.id, occurredOn, amount, description);
        const exact = exactKey(occurredOn, amount, description);
        const canonical = duplicateKey(occurredOn, amount, description);
        const reference = data.reference ?? row.parsedReference;

        if (
          seen.has(hash)
          || known.hashes.has(hash)
          || known.exact.has(exact)
          || known.canonical.has(canonical)
        ) {
          duplicatesSkipped += 1;

          await tx.importRow.update({
            where: { id: row.id },
            data: {
              parsedDate: data.occurredOn,
              parsedDescription: description,
              parsedAmountMinor: BigInt(amount),
              parsedReference: reference,
              status: "duplicate",
              error: "Skipped because this transaction is already in your ledger.",
            },
          });

          continue;
        }

        seen.add(hash);
        known.hashes.add(hash);
        known.exact.add(exact);
        known.canonical.add(canonical);

        const status = importStatus(row);

        // Settle the pending copy of this charge rather than adding a second one.
        // Matched on account, exact amount and a nearby date, since the description is
        // the one thing that cannot be relied on here.
        const settling = status === "pending"
          ? undefined
          : pendingTransactions.find(
              (candidate) =>
                !settledPendingIds.has(candidate.id)
                && candidate.amountMinor === BigInt(amount)
                && Math.abs(candidate.occurredOn.getTime() - data.occurredOn.getTime())
                  <= 5 * 24 * 60 * 60 * 1000,
            );

        if (settling) {
          settledPendingIds.add(settling.id);
          seen.add(hash);
          known.hashes.add(hash);
          known.exact.add(exact);
          known.canonical.add(canonical);

          await tx.transaction.update({
            where: { id: settling.id },
            data: {
              importBatchId: batch.id,
              categoryId: data.categoryId,
              occurredOn: data.occurredOn,
              postedAt: new Date(data.occurredOn.getTime() + 12 * 60 * 60 * 1000),
              description,
              originalDescription: originalDescription(row),
              reference,
              status,
              balanceAfterMinor: row.parsedBalanceMinor,
              dedupeHash: hash,
              isReconciled: true,
              reconciledAt: new Date(),
            },
          });

          await tx.importRow.update({
            where: { id: row.id },
            data: {
              parsedDate: data.occurredOn,
              parsedDescription: description,
              parsedAmountMinor: BigInt(amount),
              parsedReference: reference,
              status: "imported",
              transactionId: settling.id,
              error: null,
            },
          });

          pendingSettled += 1;
          imported += 1;
          continue;
        }

        const transaction = await tx.transaction.create({
          data: {
            accountId: account.id,
            importBatchId: batch.id,
            categoryId: data.categoryId,
            occurredOn: data.occurredOn,
            postedAt: status === "pending"
              ? null
              : new Date(data.occurredOn.getTime() + 12 * 60 * 60 * 1000),
            description,
            originalDescription: originalDescription(row),
            reference,
            amountMinor: BigInt(amount),
            currency: account.currency,
            direction: amount >= 0 ? "credit" : "debit",
            type: data.type,
            status,
            source: "import",
            balanceAfterMinor: row.parsedBalanceMinor,
            dedupeHash: hash,
            isReconciled: true,
            reconciledAt: new Date(),
            metadata: { import_row_id: row.id },
            createdAt: new Date(),
          },
        });

        await tx.importRow.update({
          where: { id: row.id },
          data: {
            parsedDate: data.occurredOn,
            parsedDescription: description,
            parsedAmountMinor: BigInt(amount),
            parsedReference: reference,
            status: "imported",
            transactionId: transaction.id,
            error: null,
          },
        });

        imported += 1;
      }

      await tx.importRow.updateMany({
        where: {
          importBatchId: batch.id,
          id: { notIn: ids },
          status: { not: "duplicate" },
        },
        data: { status: "ignored" },
      });

      const duplicatesDetected = await tx.importRow.count({
        where: { importBatchId: batch.id, status: "duplicate" },
      });
      const errorCount = await tx.importRow.count({
        where: { importBatchId: batch.id, status: "invalid" },
      });

      await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          status: "imported",
          rowsImported: imported,
          duplicatesDetected,
          errorCount,
          importedAt: new Date(),
          metadata: {
            ...asRecord(batch.metadata),
            duplicates_skipped: duplicatesSkipped,
            pending_settled: pendingSettled,
          },
        },
      });

      return tx.importBatch.findUnique({
        where: { id: batch.id },
        include: {
          account: true,
          rows: { orderBy: { id: "asc" } },
        },
      });
    });

    if (!result) {
      throw new ValidationError("Import not found.", 404);
    }

    return json({ data: serializeImportBatch(result) });
  });
}
