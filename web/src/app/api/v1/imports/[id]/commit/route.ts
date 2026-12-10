import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { dateKey } from "@/lib/dates";
import { suggestCategories } from "@/lib/finance/category-suggester";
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
} from "@/lib/finance/http";
import {
  asRecord,
  serializeImportBatch,
} from "@/lib/finance/serialize";
import {
  dedupeHash,
  duplicateKey,
  exactKey,
  limitString,
} from "@/lib/finance/mutations";
import { knownImportKeys } from "@/lib/finance/import-duplicates";
import { pickPendingToSettle } from "@/lib/finance/import-matching";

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

      // Each line's signed amount and duplicate keys, worked out once: the keys are
      // also what the lookup below searches for.
      const lines = resolvedRows.map((data) => {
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

        return {
          data,
          row,
          amount,
          description,
          hash: dedupeHash(account.id, occurredOn, amount, description),
          exact: exactKey(occurredOn, amount, description),
          canonical: duplicateKey(occurredOn, amount, description),
        };
      });

      const known = await knownImportKeys(tx, {
        accountId: account.id,
        dates: lines.map((line) => line.data.occurredOn),
        hashes: lines.map((line) => line.hash),
        excludeBatchId: batch.id,
        rowStatuses: ["ready", "duplicate", "imported"],
      });

      // A charge that was still pending on an earlier statement comes back on a later
      // one once it settles, often worded differently ("APPLE.COM/BILL ITUNES.COM IE"
      // then "APPLE.COM/BILL 199.99 ZAR"). Every dedupe key is built from the
      // description, so none of them catch it and the charge lands twice.
      const pendingTransactions = await tx.transaction.findMany({
        where: { accountId: account.id, deletedAt: null, status: "pending" },
        select: { id: true, occurredOn: true, amountMinor: true, description: true, originalDescription: true },
        orderBy: { occurredOn: "asc" },
      });
      const settledPendingIds = new Set<number>();

      const seen = new Set<string>();
      let imported = 0;
      let duplicatesSkipped = 0;
      let pendingSettled = 0;

      for (const { data, row, amount, description, hash, exact, canonical } of lines) {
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
        const settling = status === "pending"
          ? undefined
          : pickPendingToSettle(
              pendingTransactions,
              {
                occurredOn: data.occurredOn,
                amountMinor: BigInt(amount),
                description,
                originalDescription: originalDescription(row),
              },
              settledPendingIds,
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
