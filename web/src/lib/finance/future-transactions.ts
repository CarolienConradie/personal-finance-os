import "server-only";
import { prisma } from "@/lib/db";
import { addDays, daysUntil, fromDateKey, startOfDay } from "@/lib/dates";
import { countedTransactions } from "@/lib/finance/balances";
import { merchantWords, normaliseDetectedDescription, toDateString } from "@/lib/finance/shared";

/** How many days apart an entered payment and a planned one can be and still be the same. */
export const samePaymentDays = 7;

interface MovementAccount {
  id: number;
  name: string;
  type: string;
}

/** Money entered with a date after today: one transaction, or both halves of a transfer. */
export interface FutureMovement {
  transactionId: number;
  date: string;
  title: string;
  type: string;
  /** Below zero when it leaves `account`. A transfer always leaves it, for `toAccount`. */
  amountMinor: bigint;
  account: MovementAccount;
  toAccount: MovementAccount | null;
  category: { name: string; color: string | null; slug: string } | null;
  /** True when a planned payment already marked paid names it, so it is not free to be another. */
  settled: boolean;
  excludeFromBudget: boolean;
}

export interface PlannedPayment {
  date: string;
  title: string;
  kind: string;
  amountMinor: bigint;
  accountId: number | null;
  toAccountId: number | null;
  toAccountName: string | null;
}

/**
 * The transactions entered for after `today`, up to and including `until`.
 *
 * They are the ones a balance leaves until their day, so the forecast can add them to
 * today's balances without counting anything twice.
 */
export async function futureMovements(
  accounts: MovementAccount[],
  today: Date,
  until: Date,
): Promise<FutureMovement[]> {
  const linked = { select: { id: true }, take: 1 };
  const rows = await prisma.transaction.findMany({
    where: {
      ...countedTransactions(accounts),
      occurredOn: { gte: addDays(startOfDay(today), 1), lt: addDays(startOfDay(until), 1) },
    },
    include: {
      category: { select: { name: true, color: true, slug: true } },
      recurringOccurrences: linked,
      commitments: linked,
      incomeOccurrences: linked,
    },
    orderBy: [{ occurredOn: "asc" }, { id: "asc" }],
  });
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  const movements = joinTransfers(
    rows.flatMap((row) => {
      const account = accountsById.get(row.accountId);
      if (!account) return [];
      return {
        transactionId: row.id,
        date: toDateString(row.occurredOn),
        title: row.description,
        type: row.type,
        amountMinor: row.amountMinor,
        account,
        toAccount: null,
        category: row.category,
        settled: [row.recurringOccurrences, row.commitments, row.incomeOccurrences].some((links) => links.length > 0),
        excludeFromBudget: row.excludeFromBudget || row.excludeFromReports,
      };
    }),
  );

  // A payment marked as a card payment goes to the card, when there is only one it can be.
  const cards = accounts.filter((account) => account.type === "credit_card");
  if (cards.length !== 1) return movements;
  return movements.map((movement) =>
    isCardPayment(movement) && movement.toAccount === null && movement.account.type !== "credit_card"
      ? { ...movement, toAccount: cards[0] }
      : movement);
}

/** Whether this pays a credit card: it goes to one, or it is marked as a card payment. */
export function isCardPayment(movement: FutureMovement): boolean {
  return movement.toAccount?.type === "credit_card"
    || (movement.amountMinor < 0n && movement.category?.slug === "financial.credit_card_payment");
}

/** Equal amounts out of one account and into another on the same day are one transfer. */
function joinTransfers(movements: FutureMovement[]): FutureMovement[] {
  const arrivals = new Set(movements.filter((movement) => movement.amountMinor > 0n));
  const joined: FutureMovement[] = [];

  for (const leaving of movements.filter((movement) => movement.amountMinor <= 0n)) {
    const arriving = [...arrivals].find(
      (movement) =>
        movement.date === leaving.date
        && movement.amountMinor === -leaving.amountMinor
        && movement.account.id !== leaving.account.id,
    );
    if (arriving) arrivals.delete(arriving);
    joined.push(arriving
      ? { ...leaving, toAccount: arriving.account, settled: leaving.settled || arriving.settled }
      : leaving);
  }

  return [...joined, ...arrivals];
}

/** Words too common to say anything about what a payment is for. */
const commonWords = new Set(["and", "for", "the"]);

function sharesName(planned: PlannedPayment, description: string): boolean {
  const text = normaliseDetectedDescription(description);
  const names = [planned.title, planned.toAccountName ?? ""];
  if (names.flatMap(merchantWords).some((word) => text.includes(word))) return true;

  // A short word such as "gym" has to be there whole, or "car" would be found in "card".
  const words = new Set(text.split(" "));
  return names
    .flatMap((name) => normaliseDetectedDescription(name).split(" "))
    .some((word) => word.length === 3 && !commonWords.has(word) && words.has(word));
}

/**
 * How well an entered transaction fits a planned payment, lowest first, or null when
 * they are not the same payment.
 *
 * They are the same when the account matches, they are within seven days, the amount is
 * within a fifth, and either a word of the name or the exact amount matches. Pay needs
 * no name: banks rarely word it the way you do. A planned transfer or card payment can
 * also be entered from the other side, as money arriving in the account it goes to.
 */
export function samePaymentScore(planned: PlannedPayment, movement: FutureMovement): number | null {
  if (movement.settled) return null;

  const to = movement.toAccount?.id ?? null;
  const leavesSameAccount = movement.account.id === planned.accountId
    && (movement.amountMinor < 0n) === (planned.amountMinor < 0n)
    && (to === null || planned.toAccountId === null || to === planned.toAccountId);
  const arrivesWherePlanned = movement.account.id === planned.toAccountId && movement.amountMinor > 0n;
  if (!leavesSameAccount && !arrivesWherePlanned) return null;

  const days = Math.abs(daysUntil(fromDateKey(planned.date), fromDateKey(movement.date)));
  if (days > samePaymentDays) return null;

  const expected = magnitude(planned.amountMinor);
  const gap = magnitude(magnitude(movement.amountMinor) - expected);
  if (gap * 5n > expected) return null;

  const named = (to !== null && to === planned.toAccountId) || sharesName(planned, movement.title);
  const isPay = planned.kind === "income" && ["income", "interest"].includes(movement.type);
  if (!named && gap > 0n && !isPay) return null;

  return days * 100_000 + Number(gap) - (named ? 400_000 : 0);
}

/** The planned payment as it was entered: its own name, on the entered date for the entered amount. */
export function asEntered<T extends PlannedPayment>(planned: T, movement: FutureMovement) {
  const amount = magnitude(movement.amountMinor);
  return {
    ...planned,
    date: movement.date,
    amountMinor: planned.amountMinor < 0n ? -amount : amount,
    toAccountId: planned.toAccountId ?? movement.toAccount?.id ?? null,
    toAccountName: planned.toAccountName ?? movement.toAccount?.name ?? null,
    transactionId: movement.transactionId,
    excludeFromBudget: movement.excludeFromBudget,
  };
}

/**
 * Puts each planned payment that has been entered on its entered date, and takes the
 * transaction out of `unclaimed` so it is not listed as well.
 *
 * The best fits are settled first and each transaction stands for one payment only, so
 * one weekly payment entered early does not clear two weeks.
 */
export function claimEntered<T extends PlannedPayment>(planned: T[], unclaimed: Set<FutureMovement>): T[] {
  const fits = planned
    .flatMap((payment) =>
      [...unclaimed].flatMap((movement) => {
        const score = samePaymentScore(payment, movement);
        return score === null ? [] : { payment, movement, score };
      }),
    )
    .sort((a, b) => a.score - b.score);
  const claimed = new Map<T, FutureMovement>();

  for (const { payment, movement } of fits) {
    if (claimed.has(payment) || !unclaimed.has(movement)) continue;
    claimed.set(payment, movement);
    unclaimed.delete(movement);
  }

  return planned.map((payment) => {
    const movement = claimed.get(payment);
    return movement ? asEntered(payment, movement) : payment;
  });
}

function magnitude(minor: bigint): bigint {
  return minor < 0n ? -minor : minor;
}
