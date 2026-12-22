import "server-only";
import { prisma } from "@/lib/db";
import { addDays, daysUntil, fromDateKey, startOfDay } from "@/lib/dates";
import { countedTransactions } from "@/lib/finance/balances";
import { merchantWords, normaliseDetectedDescription, ownTransferDays, toDateString } from "@/lib/finance/shared";

/** How many days apart a transaction and a planned payment can be and still be the same. */
export const samePaymentDays = 7;

/** Puts every fit from another account after every fit from the payment's own account. */
const otherAccountRank = 1_000_000_000_000;

interface MovementAccount {
  id: number;
  name: string;
  type: string;
}

/** Money moving on one day: one transaction, or both halves of a transfer. */
export interface Movement {
  transactionId: number;
  date: string;
  title: string;
  type: string;
  /** Below zero when it leaves `account`. A transfer always leaves it, for `toAccount`. */
  amountMinor: bigint;
  account: MovementAccount;
  toAccount: MovementAccount | null;
  /** True when the transaction that put the money into `toAccount` is known as well. */
  arrived: boolean;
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
export function futureMovements(accounts: MovementAccount[], today: Date, until: Date): Promise<Movement[]> {
  return movementsBetween(accounts, addDays(today, 1), until, 0);
}

/**
 * The money that has left these accounts from `from` to `today`, both included.
 *
 * It is out of today's balances already, so a planned payment that is one of these must
 * not be taken off again. Money seen only as it arrives is left out: the account it came
 * from has not dropped yet. Both sides of a transfer are joined even when the bank dated
 * them days apart, so the second one cannot pass for another payment.
 */
export async function landedPayments(accounts: MovementAccount[], from: Date, today: Date): Promise<Movement[]> {
  const movements = await movementsBetween(accounts, from, today, ownTransferDays);
  return movements.filter((movement) => movement.amountMinor < 0n);
}

async function movementsBetween(
  accounts: MovementAccount[],
  from: Date,
  to: Date,
  transferDays: number,
): Promise<Movement[]> {
  const linked = { select: { id: true }, take: 1 };
  const rows = await prisma.transaction.findMany({
    where: {
      ...countedTransactions(accounts),
      occurredOn: { gte: startOfDay(from), lt: addDays(startOfDay(to), 1) },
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
        arrived: false,
        category: row.category,
        settled: [row.recurringOccurrences, row.commitments, row.incomeOccurrences].some((links) => links.length > 0),
        excludeFromBudget: row.excludeFromBudget || row.excludeFromReports,
      };
    }),
    transferDays,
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
export function isCardPayment(movement: Movement): boolean {
  return movement.toAccount?.type === "credit_card"
    || (movement.amountMinor < 0n && movement.category?.slug === "financial.credit_card_payment");
}

/** Equal amounts out of one account and into another within `transferDays` are one transfer. */
function joinTransfers(movements: Movement[], transferDays: number): Movement[] {
  const arrivals = new Set(movements.filter((movement) => movement.amountMinor > 0n));
  const joined: Movement[] = [];

  for (const leaving of movements.filter((movement) => movement.amountMinor <= 0n)) {
    const [arriving] = [...arrivals]
      .filter(
        (movement) =>
          daysApart(movement.date, leaving.date) <= transferDays
          && movement.amountMinor === -leaving.amountMinor
          && movement.account.id !== leaving.account.id,
      )
      .sort((a, b) => daysApart(a.date, leaving.date) - daysApart(b.date, leaving.date));
    if (arriving) arrivals.delete(arriving);
    joined.push(arriving
      ? { ...leaving, toAccount: arriving.account, arrived: true, settled: leaving.settled || arriving.settled }
      : leaving);
  }

  return [...joined, ...arrivals];
}

/** Words too common to say what a payment is for. Banks put "card" on every purchase. */
const commonWords = new Set(["and", "card", "for", "the"]);

/** Whether a bank description has a word of a payment's name in it, or of the account it goes to. */
export function sharesName(
  planned: Pick<PlannedPayment, "title" | "toAccountName">,
  description: string,
): boolean {
  const text = normaliseDetectedDescription(description);
  const names = [planned.title, planned.toAccountName ?? ""];
  if (names.flatMap(merchantWords).some((word) => !commonWords.has(word) && text.includes(word))) return true;

  // A short word such as "gym" has to be there whole, or "car" would be found in "card".
  const words = new Set(text.split(" "));
  return names
    .flatMap((name) => normaliseDetectedDescription(name).split(" "))
    .some((word) => word.length === 3 && !commonWords.has(word) && words.has(word));
}

/**
 * How well a transaction fits a planned payment, lowest first, or null when they are not
 * the same payment.
 *
 * They are the same when the account matches, they are within seven days, the amount is
 * within a fifth, and either a word of the name or the exact amount matches. Pay needs
 * no name: banks rarely word it the way you do. A planned transfer or card payment can
 * also be entered from the other side, as money arriving in the account it goes to.
 *
 * Money leaving another account can be the payment too, but only on firmer ground: a bill
 * needs a word of its name in common, and a transfer or card payment has to reach the
 * account it was planned for. Money moved between your own accounts never pays a bill,
 * however it is named. Fits from the payment's own account always come first.
 */
export function samePaymentScore(planned: PlannedPayment, movement: Movement): number | null {
  if (movement.settled) return null;

  const to = movement.toAccount?.id ?? null;
  const leavesSameAccount = movement.account.id === planned.accountId
    && (movement.amountMinor < 0n) === (planned.amountMinor < 0n)
    && (to === null || planned.toAccountId === null || to === planned.toAccountId);
  const arrivesWherePlanned = movement.account.id === planned.toAccountId && movement.amountMinor > 0n;
  const leavesAnotherAccount = !leavesSameAccount
    && !arrivesWherePlanned
    && movement.account.id !== planned.accountId
    && movement.amountMinor < 0n
    && planned.amountMinor < 0n
    && (planned.toAccountId === null ? to === null && movement.type !== "transfer" : to === planned.toAccountId);
  if (!leavesSameAccount && !arrivesWherePlanned && !leavesAnotherAccount) return null;

  const days = daysApart(planned.date, movement.date);
  if (days > samePaymentDays) return null;

  const expected = magnitude(planned.amountMinor);
  const gap = magnitude(magnitude(movement.amountMinor) - expected);
  if (gap * 5n > expected) return null;

  const named = (to !== null && to === planned.toAccountId) || sharesName(planned, movement.title);
  const isPay = planned.kind === "income" && ["income", "interest"].includes(movement.type);
  if (!named && (gap > 0n || leavesAnotherAccount) && !isPay) return null;

  return (leavesAnotherAccount ? otherAccountRank : 0) + days * 100_000 + Number(gap) - (named ? 400_000 : 0);
}

/**
 * How well a transaction covers a card payment by paying more than it asked for, lowest
 * first, or null when it does not.
 *
 * Paying R2 000 when the card asked for R400 leaves nothing more to pay on the due date,
 * so the amount may be any size above it. In return the money has to be known to go to
 * that card, by the due date or once that has come. Money seen only as it arrives may be
 * a refund.
 */
export function largerCardPaymentScore(planned: PlannedPayment, movement: Movement, today: string): number | null {
  const paid = magnitude(movement.amountMinor);
  if (paid <= magnitude(planned.amountMinor)) return null;
  if (movement.date > planned.date && planned.date > today) return null;

  if (!movement.toAccount || movement.toAccount.id !== planned.toAccountId) return null;

  return samePaymentScore({ ...planned, amountMinor: -paid }, movement);
}

/** A payment a card asks for on one due date. */
export interface CardDue {
  cardId: number;
  dueOn: string;
  /** The first day money paid to the card is for this payment and not the one before. */
  countsFrom: string;
  today: string;
}

/**
 * Whether money left an account for this card in time to count towards the payment `due`:
 * by the due date, or up to a week late once that has come.
 */
export function paidTowardsCard(due: CardDue, movement: Movement): boolean {
  if (movement.toAccount?.id !== due.cardId || movement.amountMinor >= 0n) return false;
  if (movement.date <= due.dueOn) return movement.date >= due.countsFrom;
  return due.dueOn <= due.today && daysApart(due.dueOn, movement.date) <= samePaymentDays;
}

/**
 * The planned payment as it was entered: its own name, on the entered date for the entered
 * amount, and from the account it was entered on.
 */
export function asEntered<T extends PlannedPayment>(planned: T, movement: Movement) {
  const amount = magnitude(movement.amountMinor);
  const fromAnotherAccount = movement.amountMinor < 0n && movement.account.id !== planned.accountId;
  return {
    ...planned,
    ...(fromAnotherAccount ? { accountId: movement.account.id, accountName: movement.account.name } : {}),
    date: movement.date,
    amountMinor: planned.amountMinor < 0n ? -amount : amount,
    toAccountId: planned.toAccountId ?? movement.toAccount?.id ?? null,
    toAccountName: planned.toAccountName ?? movement.toAccount?.name ?? null,
    transactionId: movement.transactionId,
    excludeFromBudget: movement.excludeFromBudget,
  };
}

/** Whether a transaction paid a planned payment before it was due. */
function paidEarly(planned: PlannedPayment, movement: Movement): boolean {
  return movement.date < planned.date;
}

/**
 * Finds the transaction each planned payment is, among those entered for a later date
 * and those that have `landed`, and takes it out of its set so it counts once.
 *
 * One entered for a later date gives the payment its date and amount. One that landed
 * before the payment was due has paid it, so the payment goes under `alreadyPaid`
 * instead. One that landed on the day or after leaves the payment in `events` on its own
 * day, and in `paid` as well with that transaction, so the forecast knows not to wait for it.
 *
 * The best fits are settled first and each transaction stands for one payment only, so
 * one weekly payment entered early does not clear two weeks. `earlier` holds payments
 * that are not in the forecast but that something landed could be for, such as last
 * week's. They come first, so a transaction as near to one as to the next is for the
 * older.
 */
export function claimPayments<T extends PlannedPayment>(
  planned: T[],
  earlier: PlannedPayment[],
  entered: Set<Movement>,
  landed: Set<Movement>,
) {
  const fitsFor = (payments: PlannedPayment[], movements: Movement[]) =>
    payments.flatMap((payment) =>
      movements.flatMap((movement) => {
        const score = samePaymentScore(payment, movement);
        return score === null ? [] : { payment, movement, score };
      }),
    );
  const fits = [...fitsFor(earlier, [...landed]), ...fitsFor(planned, [...landed, ...entered])]
    .sort((a, b) => a.score - b.score);
  const claimed = new Map<PlannedPayment, Movement>();
  const taken = new Set<Movement>();

  for (const { payment, movement } of fits) {
    if (claimed.has(payment) || taken.has(movement)) continue;
    claimed.set(payment, movement);
    taken.add(movement);
  }

  const events: T[] = [];
  const paid = new Map<T, number>();
  const alreadyPaid: Array<T & { transactionId: number }> = [];

  for (const payment of planned) {
    const movement = claimed.get(payment);
    if (movement && entered.has(movement)) events.push(asEntered(payment, movement));
    else if (movement && paidEarly(payment, movement)) {
      alreadyPaid.push({ ...payment, transactionId: movement.transactionId });
    } else {
      events.push(payment);
      if (movement) paid.set(payment, movement.transactionId);
    }
  }

  for (const movement of taken) {
    entered.delete(movement);
    landed.delete(movement);
  }

  return { events, paid, alreadyPaid };
}

function daysApart(a: string, b: string): number {
  return Math.abs(daysUntil(fromDateKey(a), fromDateKey(b)));
}

function magnitude(minor: bigint): bigint {
  return minor < 0n ? -minor : minor;
}
