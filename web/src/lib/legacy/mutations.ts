import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import {
  addDays,
  addMonthsNoOverflow,
  dateKey,
  endOfMonth,
  startOfDay,
  startOfMonth,
} from "@/lib/dates";
import { ValidationError } from "@/lib/legacy/http";
import { countedStatuses } from "@/lib/legacy/shared";

export async function accountBalanceMinor(accountId: number): Promise<bigint> {
  const account = await prisma.account.findFirst({
    where: { id: accountId, deletedAt: null },
    select: { openingBalanceMinor: true },
  });

  if (!account) {
    throw new ValidationError("Account not found.", 404);
  }

  const sums = await prisma.transaction.aggregate({
    where: { accountId, deletedAt: null, status: { in: [...countedStatuses] } },
    _sum: { amountMinor: true },
  });

  return account.openingBalanceMinor + (sums._sum.amountMinor ?? 0n);
}

function setDayOfMonth(date: Date, day: number): Date {
  const target = new Date(date);
  const lastDay = endOfMonth(target).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

export function advanceRecurringDate(
  date: Date,
  frequency: string,
  intervalCount: number,
  intervalDays: number | null,
): Date {
  const count = Math.max(1, intervalCount);

  switch (frequency) {
    case "weekly":
      return addDays(date, 7 * count);
    case "fortnightly":
      return addDays(date, 14 * count);
    case "monthly":
      return addMonthsNoOverflow(date, count);
    case "quarterly":
      return addMonthsNoOverflow(date, count * 3);
    case "annually":
      return addMonthsNoOverflow(date, count * 12);
    case "custom":
      return addDays(date, (intervalDays ?? 30) * count);
    default:
      return addMonthsNoOverflow(date, count);
  }
}

export function nextRecurringDate(
  payment: {
    frequency: string;
    intervalCount: number;
    intervalDays: number | null;
    dayOfMonth: number | null;
  },
  from: Date,
): Date {
  let next = advanceRecurringDate(
    from,
    payment.frequency,
    payment.intervalCount,
    payment.intervalDays,
  );

  if (
    ["monthly", "quarterly", "annually"].includes(payment.frequency)
    && payment.dayOfMonth !== null
  ) {
    next = setDayOfMonth(next, payment.dayOfMonth);
  }

  return startOfDay(next);
}

export function recurringHorizon(startDate: Date): Date {
  return addMonthsNoOverflow(startDate, 13);
}

export async function materialiseRecurringPayment(
  payment: {
    id: number;
    frequency: string;
    intervalCount: number;
    intervalDays: number | null;
    dayOfMonth: number | null;
    startDate: Date;
    endDate: Date | null;
    nextDueDate: Date;
    amountMinor: bigint;
  },
  until: Date,
): Promise<void> {
  let current = startOfDay(payment.nextDueDate ?? payment.startDate);
  const end = startOfDay(until);

  if (current.getTime() < payment.startDate.getTime()) {
    current = startOfDay(payment.startDate);
  }

  let guard = 0;

  while (current.getTime() <= end.getTime() && guard < 500) {
    if (payment.endDate && current.getTime() > payment.endDate.getTime()) {
      break;
    }

      const existing = await prisma.recurringOccurrence.findFirst({
        where: {
          recurringPaymentId: payment.id,
          dueDate: { gte: current, lt: addDays(current, 1) },
        },
        select: { id: true },
      });


    if (!existing) {
      await prisma.recurringOccurrence.create({
        data: {
          recurringPaymentId: payment.id,
          dueDate: current,
          amountMinor: payment.amountMinor,
          status: "scheduled",
          createdAt: new Date(),
        },
      });
    }

    current = nextRecurringDate(payment, current);
    guard += 1;
  }
}

export function squish(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function limitString(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

export function dedupeHash(
  accountId: number,
  date: string,
  amount: number,
  description: string,
): string {
  const normalised = squish(description.replace(/\b\d{4,}\b/g, "")).toLowerCase();

  return createHash("sha256")
    .update(`${accountId}|${date}|${amount}|${normalised}`)
    .digest("hex");
}

export function exactKey(date: string, amount: number, description: string): string {
  return `${date}|${amount}|${squish(description).toLowerCase()}`;
}

export function duplicateKey(date: string, amount: number, description: string): string {
  const normalised = squish(
    description
      .replace(/\b\d+(?:[.,]\d{2})?\s*(?:zar|usd|eur|gbp)\b/gi, " ")
      .replace(/\b\d{4,}\b/g, " ")
      .replace(/\b(?:zar|usd|eur|gbp|us|za)\b/gi, " ")
      .replace(/[^a-z0-9]+/gi, " ")
      .trim()
      .toLowerCase(),
  )
    .split(" ")
    .filter((word, index, words) => word !== "" && words.indexOf(word) === index)
    .join(" ");

  return `${date}|${Math.abs(amount)}|${normalised}`;
}

export function nextExpectedDate(day: number): Date {
  const today = startOfDay(new Date());
  const monthStart = startOfMonth(today);
  const candidate = addDays(
    monthStart,
    Math.min(day, endOfMonth(monthStart).getUTCDate()) - 1,
  );

  if (candidate.getTime() < today.getTime()) {
    const nextMonth = addMonthsNoOverflow(monthStart, 1);
    return addDays(nextMonth, Math.min(day, endOfMonth(nextMonth).getUTCDate()) - 1);
  }

  return candidate;
}

export function todayKey(): string {
  return dateKey(new Date());
}

export function privateStorageRoot(): string {
  if (process.env.VERCEL) {
    return path.join("/tmp", "finance-storage", "private");
  }
  return path.join(process.cwd(), "storage", "private");
}

export function resolveStoredPath(relativePath: string): string {
  const root = path.resolve(privateStorageRoot());
  const target = path.resolve(root, relativePath);

  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new ValidationError("Invalid stored path.");
  }

  return target;
}

function safeFilename(filename: string): string {
  const base = path.basename(filename).replace(/[^A-Za-z0-9._-]+/g, "_");

  return base === "" ? "upload" : base;
}

export async function writePrivateFile(
  folder: string,
  filename: string,
  bytes: Uint8Array,
): Promise<string> {
  const storedName = `${randomUUID()}-${safeFilename(filename)}`;
  const relativePath = `${folder}/${storedName}`;
  const target = resolveStoredPath(relativePath);

  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);

  return relativePath;
}

export async function deletePrivateFile(relativePath: string | null): Promise<void> {
  if (!relativePath) {
    return;
  }

  try {
    await unlink(resolveStoredPath(relativePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
}

/**
 * The posted bank line that most likely paid an obligation.
 *
 * Linking the two keeps the obligation out of "unexpected" on the forecast accuracy
 * panel: without a link, reconciliation can only guess from date and amount, and a
 * payment that landed late or for a different amount gets reported twice — once as a
 * missed obligation and once as spending nobody planned for.
 */
export async function findObligationTransaction(options: {
  accountId: number | null;
  amountMinor: bigint;
  dueDate: Date;
  description: string;
}): Promise<number | null> {
  const { accountId, dueDate, description } = options;
  if (accountId === null) return null;

  const target = options.amountMinor < 0n ? -options.amountMinor : options.amountMinor;
  if (target <= 0n) return null;

  const candidates = await prisma.transaction.findMany({
    where: {
      deletedAt: null,
      accountId,
      status: "posted",
      direction: "debit",
      occurredOn: { gte: addDays(dueDate, -10), lte: addDays(dueDate, 10) },
      type: { in: ["expense", "fee", "transfer"] },
      recurringOccurrences: { none: {} },
      commitments: { none: {} },
    },
    select: { id: true, occurredOn: true, amountMinor: true, description: true },
  });

  const words = squish(description.toLowerCase().replace(/[^a-z0-9]+/g, " "))
    .split(" ")
    .filter((word) => word.length >= 4);

  let best: { id: number; score: number } | null = null;

  for (const candidate of candidates) {
    const amount = candidate.amountMinor < 0n ? -candidate.amountMinor : candidate.amountMinor;
    const difference = amount > target ? amount - target : target - amount;
    const tolerance = target / 2n;
    if (difference > tolerance) continue;

    const days = Math.abs(
      Math.round((candidate.occurredOn.getTime() - dueDate.getTime()) / 86400000),
    );
    const haystack = candidate.description.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const namesMatch = words.some((word) => haystack.includes(word));

    const score = days * 100000 + Number(difference) - (namesMatch ? 400000 : 0);

    if (best === null || score < best.score) {
      best = { id: candidate.id, score };
    }
  }

  return best?.id ?? null;
}
