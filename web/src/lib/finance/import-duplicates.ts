import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { dateKey } from "@/lib/dates";
import { lookupWindow } from "@/lib/finance/import-matching";
import { dedupeHash, duplicateKey, exactKey } from "@/lib/finance/mutations";
import { asRecord } from "@/lib/finance/serialize";

type Client = Prisma.TransactionClient;

export type KnownKeys = {
  hashes: Set<string>;
  exact: Set<string>;
  canonical: Set<string>;
};

/**
 * The duplicate keys already taken on an account, for the lines in one import.
 *
 * This used to read every transaction and every import row the account ever had.
 * Every key includes the date, so only the batch's dates can collide: the lookup
 * now reads those dates (plus a week either side, see lookupWindow) through the
 * account + date index, and any transaction carrying one of the batch's hashes
 * through the account + dedupe hash index.
 */
export async function knownImportKeys(
  client: Client,
  options: {
    accountId: number;
    dates: Date[];
    hashes: string[];
    /** The batch being committed, whose own rows are not duplicates of themselves. */
    excludeBatchId?: number;
    /** Only import rows in these states count; all of them when left out. */
    rowStatuses?: string[];
  },
): Promise<KnownKeys> {
  const known: KnownKeys = { hashes: new Set(), exact: new Set(), canonical: new Set() };
  const window = lookupWindow(options.dates);
  if (!window) return known;

  const dateRange = { gte: window.from, lt: window.to };
  const [transactions, rows] = await Promise.all([
    client.transaction.findMany({
      where: {
        accountId: options.accountId,
        deletedAt: null,
        OR: [
          { occurredOn: dateRange },
          ...(options.hashes.length > 0 ? [{ dedupeHash: { in: options.hashes } }] : []),
        ],
      },
      select: { occurredOn: true, description: true, amountMinor: true, dedupeHash: true },
    }),
    client.importRow.findMany({
      where: {
        parsedDate: dateRange,
        ...(options.rowStatuses ? { status: { in: options.rowStatuses } } : {}),
        batch: {
          accountId: options.accountId,
          status: { in: ["review", "imported"] },
          ...(options.excludeBatchId !== undefined ? { id: { not: options.excludeBatchId } } : {}),
        },
      },
      select: { parsedDate: true, parsedDescription: true, parsedAmountMinor: true, rawData: true },
    }),
  ]);

  for (const transaction of transactions) {
    const date = dateKey(transaction.occurredOn);
    const amount = Number(transaction.amountMinor);
    if (transaction.dedupeHash) known.hashes.add(transaction.dedupeHash);
    known.exact.add(exactKey(date, amount, transaction.description));
    known.canonical.add(duplicateKey(date, amount, transaction.description));
  }

  for (const row of rows) {
    if (!row.parsedDate) continue;
    const date = dateKey(row.parsedDate);
    const amount = Number(row.parsedAmountMinor ?? 0n);
    const description = row.parsedDescription ?? "";
    const stored = asRecord(row.rawData).dedupe_hash;
    known.hashes.add(typeof stored === "string" ? stored : dedupeHash(options.accountId, date, amount, description));
    known.exact.add(exactKey(date, amount, description));
    known.canonical.add(duplicateKey(date, amount, description));
  }

  return known;
}
