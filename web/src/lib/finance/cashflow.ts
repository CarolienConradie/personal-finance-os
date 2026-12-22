import { prisma } from "@/lib/db";
import {
  addDays,
  addMonthsNoOverflow,
  dateKey,
  daysUntil,
  endOfMonth,
  fromDateKey,
  monthlyDateFrom,
  nextMonthOnDay,
  nextPaydayDetails,
  previousBusinessDay,
  startOfDay,
  startOfMonth,
} from "@/lib/dates";
import type {
  DashboardAlert,
  ForecastData,
  ForecastDay,
  ForecastEvent,
  ReconciliationData,
  ReconciliationItem,
} from "@/lib/finance/api";
import { accountBalances, countedTransactions } from "@/lib/finance/balances";
import {
  asEntered,
  claimPayments,
  futureMovements,
  isCardPayment,
  landedPayments,
  largerCardPaymentScore,
  paidTowardsCard,
  samePaymentDays,
  samePaymentScore,
  sharesName,
  type CardDue,
  type Movement,
} from "@/lib/finance/future-transactions";
import { isDebtAccount, owedMinor } from "@/lib/finance/net-worth";
import {
  countedStatuses,
  transferCategorySlugs,
  merchantWords,
  metadataBeneficiary,
  normaliseDetectedDescription,
  titleCase,
  toDateString,
  toMoney,
} from "@/lib/finance/shared";

type PaymentStrategy = "minimum" | "statement" | "full_balance" | "median";

interface InternalEvent {
  date: string;
  title: string;
  kind: string;
  referenceId: number | string;
  amountMinor: bigint;
  accountId: number | null;
  accountName: string;
  toAccountId: number | null;
  toAccountName: string | null;
  category: string | null;
  categoryColor: string | null;
  categorySlug?: string | null;
  status: string;
  confirmed: boolean;
  cadenceLabel?: string;
  patternKey?: string;
  paymentStrategy?: PaymentStrategy;
  /** The transaction entered for a later date that this is, or the one that already paid it. */
  transactionId?: number;
  excludeFromBudget?: boolean;
  /** For a bill or card payment: how many days late it is still waited for. */
  graceDays?: number;
  /** The day an overdue payment was due. Its `date` is today, when it is taken off instead. */
  dueOn?: string;
  /** True when it is listed today and has not been paid, so it still has to come off. */
  outstanding?: boolean;
  /** The transaction that paid it on its day or after, for one still listed on that day. */
  paidBy?: number;
  paidSoFar?: PaidSoFar;
}

/** The money that has gone towards a card payment, in however many parts. */
interface PaidSoFar {
  title: string;
  dueOn: string;
  /** How much of what the card asked for these were to pay. The rest is still listed. */
  askedMinor: bigint;
  movements: Movement[];
}

interface DetectedItem {
  key: string;
  name: string;
  amountMinor: number;
  cadenceLabel: string;
  /** Every day it is expected, soonest first. */
  dates: string[];
  accountId: number;
  accountName: string;
  category: string | null;
  categoryColor: string | null;
  categorySlug: string | null;
}

interface TransactionWithRelations {
  id: number;
  accountId: number;
  occurredOn: Date;
  description: string;
  amountMinor: bigint;
  currency: string;
  account: { id: number; name: string; type: string; isActive: boolean } | null;
  category: { name: string; color: string | null; slug: string } | null;
}

function maxBigInt(left: bigint, right: bigint): bigint {
  return left > right ? left : right;
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function sumBalances(balances: Map<number, bigint>, ids: number[]): bigint {
  let total = 0n;
  for (const id of ids) {
    total += balances.get(id) ?? 0n;
  }
  return total;
}

function moneyMessage(minor: bigint): string {
  const [whole, decimals] = (Math.abs(Number(minor)) / 100).toFixed(2).split(".");
  return `R${whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${decimals}`;
}

function dayLabel(date: Date): string {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function advanceFrequency(
  frequency: string,
  date: Date,
  intervalCount: number,
  intervalDays: number | null,
): Date {
  switch (frequency) {
    case "weekly":
      return addDays(date, intervalCount * 7);
    case "fortnightly":
      return addDays(date, intervalCount * 14);
    case "monthly":
      return addMonthsNoOverflow(date, intervalCount);
    case "quarterly":
      return addMonthsNoOverflow(date, intervalCount * 3);
    case "annually":
      return addMonthsNoOverflow(date, intervalCount * 12);
    default:
      return addDays(date, (intervalDays ?? 30) * intervalCount);
  }
}

function withDayOfMonth(date: Date, day: number | null): Date {
  if (!day) return date;
  const lastDay = endOfMonth(date).getUTCDate();
  const next = new Date(date);
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * Expected pays the schedule no longer has a slot for.
 *
 * Each is judged by the slot the schedule gave it, not the date it sits on now. Moving
 * December's pay from the 24th to the 18th by hand used to make it look like a pay the
 * schedule had dropped: it was deleted, and the 24th put back in its place.
 */
export function staleIncomeOccurrences(
  occurrences: Array<{ id: number; expectedDate: Date; scheduledDate: Date | null }>,
  scheduled: Set<string>,
): number[] {
  return occurrences
    .filter((occurrence) => !scheduled.has(dateKey(occurrence.scheduledDate ?? occurrence.expectedDate)))
    .map((occurrence) => occurrence.id);
}

async function materialiseSchedules(until: Date): Promise<void> {
  const end = startOfDay(until);
  const [payments, sources, existingRecurring, existingIncome] = await Promise.all([
    prisma.recurringPayment.findMany({
      where: { isActive: true, deletedAt: null },
    }),
    prisma.incomeSource.findMany({ where: { isActive: true } }),
    // An occurrence fills the slot the schedule gave it, wherever it has been moved
    // since, so slots are matched on that and not on the date it now sits on.
    prisma.recurringOccurrence.findMany({
      where: { OR: [{ dueDate: { lte: end } }, { scheduledDate: { lte: end } }] },
      select: { recurringPaymentId: true, dueDate: true, scheduledDate: true },
    }),
    prisma.incomeOccurrence.findMany({
      where: { OR: [{ expectedDate: { lte: end } }, { scheduledDate: { lte: end } }] },
      select: { incomeSourceId: true, expectedDate: true, scheduledDate: true },
    }),
  ]);

  const recurringKeys = new Set(
    existingRecurring.map(
      (item) => `${item.recurringPaymentId}:${dateKey(item.scheduledDate ?? item.dueDate)}`,
    ),
  );
  const incomeKeys = new Set(
    existingIncome.map(
      (item) => `${item.incomeSourceId}:${dateKey(item.scheduledDate ?? item.expectedDate)}`,
    ),
  );
  const newRecurring: Array<{
    recurringPaymentId: number;
    dueDate: Date;
    amountMinor: bigint;
    status: string;
  }> = [];
  const newIncome: Array<{
    incomeSourceId: number;
    expectedDate: Date;
    expectedAmountMinor: bigint;
    status: string;
  }> = [];

  for (const payment of payments) {
    let current = startOfDay(payment.nextDueDate ?? payment.startDate);
    if (payment.startDate && current < startOfDay(payment.startDate)) {
      current = startOfDay(payment.startDate);
    }

    let guard = 0;
    while (current <= end && guard < 500) {
      if (payment.endDate && current > startOfDay(payment.endDate)) break;

      const key = `${payment.id}:${dateKey(current)}`;
      if (!recurringKeys.has(key)) {
        recurringKeys.add(key);
        newRecurring.push({
          recurringPaymentId: payment.id,
          dueDate: current,
          amountMinor: payment.amountMinor,
          status: "scheduled",
        });
      }

      let next = advanceFrequency(
        payment.frequency,
        current,
        Math.max(1, payment.intervalCount),
        payment.intervalDays,
      );
      if (["monthly", "quarterly", "annually"].includes(payment.frequency)) {
        next = withDayOfMonth(next, payment.dayOfMonth);
      }
      current = startOfDay(next);
      guard += 1;
    }
  }

  // Dates each source is scheduled to pay on, so occurrences left behind by an older
  // schedule can be cleared out below.
  const scheduledIncomeDates = new Map<number, Set<string>>();

  for (const source of sources) {
    let current = startOfDay(source.nextExpectedDate ?? source.startDate ?? end);
    if (source.startDate && current < startOfDay(source.startDate)) {
      current = startOfDay(source.startDate);
    }

    const scheduled = new Set<string>();
    scheduledIncomeDates.set(source.id, scheduled);

    let guard = 0;
    while (current <= end && guard < 500) {
      if (source.endDate && current > startOfDay(source.endDate)) break;

      // Payday that lands on a weekend or a public holiday is paid on the working day
      // before it, never after. `current` stays on the nominal day so the schedule is
      // measured from the 25th each month rather than drifting earlier from whatever
      // last month's adjusted date happened to be.
      const paidOn = previousBusinessDay(current);

      scheduled.add(dateKey(paidOn));

      const key = `${source.id}:${dateKey(paidOn)}`;
      if (!incomeKeys.has(key)) {
        incomeKeys.add(key);
        newIncome.push({
          incomeSourceId: source.id,
          expectedDate: paidOn,
          expectedAmountMinor: source.netAmountMinor,
          status: "expected",
        });
      }

      let next = advanceFrequency(source.frequency, current, 1, null);
      if (["monthly", "quarterly", "annually"].includes(source.frequency)) {
        next = withDayOfMonth(next, source.expectedDay);
      }
      current = startOfDay(next);
      guard += 1;
    }
  }

  await Promise.all([
    newRecurring.length > 0
      ? prisma.recurringOccurrence.createMany({ data: newRecurring, skipDuplicates: true })
      : Promise.resolve(),
    newIncome.length > 0
      ? prisma.incomeOccurrence.createMany({ data: newIncome, skipDuplicates: true })
      : Promise.resolve(),
  ]);

  // Changing when a source pays — a payslip moving payday from the 17th to the 25th,
  // say — used to leave the old date sitting in the forecast next to the new one. For
  // money still to come the schedule is the only truth, so drop what it no longer
  // expects. Anything already received, or tied to a transaction, is left alone, and a
  // pay moved by hand is judged by the slot it was moved from.
  const today = startOfDay(new Date());

  for (const [sourceId, scheduled] of scheduledIncomeDates) {
    const candidates = await prisma.incomeOccurrence.findMany({
      where: {
        incomeSourceId: sourceId,
        status: "expected",
        transactionId: null,
        OR: [
          { scheduledDate: null, expectedDate: { gt: today, lte: end } },
          { scheduledDate: { gt: today, lte: end } },
        ],
      },
      select: { id: true, expectedDate: true, scheduledDate: true },
    });

    const staleIds = staleIncomeOccurrences(candidates, scheduled);

    if (staleIds.length > 0) {
      await prisma.incomeOccurrence.deleteMany({ where: { id: { in: staleIds } } });
    }
  }
}

/** How far either side of its day a pay can land and still count as that pay. */
const incomeMatchDays = 7;

/**
 * Which landed transaction, if any, is the pay an occurrence expected.
 *
 * The closest amount wins, then the closest date: a salary can vary with a bonus or a
 * deduction, so the date alone is not enough to tell two apart.
 *
 * A pay that is not due yet only counts when it is within a fifth of the amount
 * expected. Otherwise interest landing a few days before payday would be taken for the
 * salary. An early pay far off the amount, such as a salary doubled by a 13th cheque,
 * waits until its day and is matched then.
 */
export function receivedIncomeMatch<T extends { occurredOn: Date; amountMinor: bigint }>(
  occurrence: { expectedDate: Date; expectedAmountMinor: bigint },
  candidates: T[],
  today: Date,
): T | null {
  const expected = occurrence.expectedAmountMinor;
  const gap = (row: T) => (row.amountMinor > expected ? row.amountMinor - expected : expected - row.amountMinor);
  const due = occurrence.expectedDate <= today;
  const eligible = due ? candidates : candidates.filter((row) => gap(row) * 5n <= expected);
  if (eligible.length === 0) return null;

  const score = (row: T) =>
    Number(gap(row))
    + Math.abs(Math.round((row.occurredOn.getTime() - occurrence.expectedDate.getTime()) / 86400000)) * 1000;
  return eligible.reduce((pick, candidate) => (score(candidate) < score(pick) ? candidate : pick));
}

/**
 * Tie income that has already landed to the occurrence that expected it.
 *
 * Nothing moved an occurrence off "expected" when the money actually arrived, so a
 * salary paid this morning kept showing under what is still to come.
 *
 * Pays due in the coming week are looked at too. Only pays already due used to be, so
 * December's salary paid on the 18th stayed expected on the 24th: the forecast counted
 * it twice and payday still counted down to it.
 *
 * Pay entered for a later date has not landed, so it settles nothing until its day.
 */
async function settleReceivedIncome(today: Date): Promise<void> {
  const occurrences = await prisma.incomeOccurrence.findMany({
    where: {
      status: "expected",
      transactionId: null,
      expectedDate: { gte: addDays(today, -60), lte: addDays(today, incomeMatchDays) },
      incomeSource: { isActive: true },
    },
    include: { incomeSource: { select: { accountId: true } } },
    orderBy: { expectedDate: "asc" },
  });

  if (occurrences.length === 0) return;

  for (const occurrence of occurrences) {
    const accountId = occurrence.incomeSource.accountId;
    if (accountId === null) continue;
    const latest = addDays(occurrence.expectedDate, incomeMatchDays);

    const candidates = await prisma.transaction.findMany({
      where: {
        deletedAt: null,
        accountId,
        status: "posted",
        type: { in: ["income", "interest"] },
        amountMinor: { gt: 0n },
        occurredOn: {
          gte: addDays(occurrence.expectedDate, -incomeMatchDays),
          lte: latest < today ? latest : today,
        },
        incomeOccurrences: { none: {} },
      },
      select: { id: true, occurredOn: true, amountMinor: true },
    });

    const best = receivedIncomeMatch(occurrence, candidates, today);
    if (!best) continue;

    await prisma.incomeOccurrence.update({
      where: { id: occurrence.id },
      data: {
        status: "received",
        actualDate: best.occurredOn,
        actualAmountMinor: best.amountMinor,
        transactionId: best.id,
      },
    });
  }
}

function medianMinor(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

async function typicalCreditCardPayment(
  detail: { accountId: number; minimumPaymentMinor: bigint; statementBalanceMinor: bigint },
  from: Date,
): Promise<number> {
  const fallback = Number(
    maxBigInt(detail.minimumPaymentMinor, detail.statementBalanceMinor),
  );

  const category = await prisma.category.findFirst({ where: { slug: "financial.credit_card_payment" } });
  if (!category) return fallback;

  const end = addDays(startOfMonth(from), -1);
  const start = addMonthsNoOverflow(startOfMonth(end), -5);

  const transactions = await prisma.transaction.findMany({
    where: {
      deletedAt: null,
      accountId: detail.accountId,
      categoryId: category.id,
      amountMinor: { gt: 0n },
      description: { contains: "credit", mode: "insensitive" },
      occurredOn: { gte: start, lte: end },
    },
    select: { occurredOn: true, amountMinor: true },
  });

  const byMonth = new Map<string, number>();
  for (const transaction of transactions) {
    const key = dateKey(transaction.occurredOn).slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0) + Number(transaction.amountMinor));
  }

  const totals = [...byMonth.values()].filter((total) => total > 0).sort((a, b) => a - b);
  if (totals.length === 0) return fallback;

  if (totals.length >= 4) {
    const q1 = totals[Math.floor((totals.length - 1) * 0.25)];
    const q3 = totals[Math.floor((totals.length - 1) * 0.75)];
    const low = q1 - (q3 - q1) * 1.5;
    const high = q3 + (q3 - q1) * 1.5;
    const retained = totals.filter((total) => total >= low && total <= high);
    if (retained.length > 0) return medianMinor(retained);
  }

  return medianMinor(totals);
}

/** The cards something was bought on in the last two months. Interest and fees are not use. */
async function cardsInUse(accounts: Array<{ id: number; type: string }>, today: Date): Promise<Set<number>> {
  const cards = accounts.filter((account) => account.type === "credit_card");
  const bought = await prisma.transaction.findMany({
    where: {
      ...countedTransactions(cards),
      type: "expense",
      amountMinor: { lt: 0n },
      occurredOn: { gte: addMonthsNoOverflow(today, -2), lt: addDays(today, 1) },
      NOT: { category: { slug: { in: ["financial.credit_card_interest", "financial.bank_fees"] } } },
    },
    distinct: ["accountId"],
    select: { accountId: true },
  });
  return new Set(bought.map((transaction) => transaction.accountId));
}

/**
 * What a card's balance will be at `dueDate`, given today's balance plus the card
 * activity projected between now and then, payments planned before it included.
 *
 * A credit card balance is negative when money is owed. A *positive* balance means
 * the card has been paid beyond what was owed and is sitting in credit, so nothing
 * is due. Taking the absolute value here used to turn that credit into a phantom
 * amount owed, and produced a credit card repayment in the forecast.
 *
 * `entered` is what you have entered for later dates: a charge adds to what is owed,
 * and money paid in takes off it.
 */
function projectedCardBalance(
  accountId: number,
  dueDate: string,
  balances: Map<number, bigint>,
  events: InternalEvent[],
  asOfKey: string,
  entered: Movement[],
): bigint {
  let balance = balances.get(accountId) ?? 0n;

  for (const movement of entered) {
    if (movement.date >= dueDate) continue;
    if (movement.account.id === accountId) balance += movement.amountMinor;
    // A transfer is money leaving its own account, so below zero, and here it arrives.
    if (movement.toAccount?.id === accountId) balance -= movement.amountMinor;
  }

  for (const event of events) {
    if ((event.date <= asOfKey && !event.outstanding) || event.date >= dueDate) continue;
    if (event.accountId === accountId) balance += event.amountMinor;
    if (event.toAccountId === accountId) balance -= event.amountMinor;
  }

  return balance;
}

function creditCardPaymentAmount(
  detail: {
    accountId: number;
    minimumPaymentMinor: bigint;
    statementBalanceMinor: bigint;
  },
  strategy: "minimum" | "statement" | "full_balance",
  dueDate: string,
  balances: Map<number, bigint>,
  events: InternalEvent[],
  asOfKey: string,
  entered: Movement[],
): bigint {
  const outstanding = owedMinor(
    projectedCardBalance(detail.accountId, dueDate, balances, events, asOfKey, entered),
  );

  if (strategy === "minimum") {
    return minBigInt(maxBigInt(0n, detail.minimumPaymentMinor), outstanding);
  }
  if (strategy === "statement") {
    return minBigInt(maxBigInt(0n, detail.statementBalanceMinor), outstanding);
  }
  return outstanding;
}

function inferCadence(gaps: number[]): string | null {
  if (gaps.length === 0) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)];
  if (median >= 5 && median <= 9) return "weekly";
  if (median >= 12 && median <= 16) return "fortnightly";
  if (median >= 25 && median <= 35) return "monthly";
  if (median >= 85 && median <= 95) return "quarterly";
  return null;
}

function cadenceLabel(cadence: string): string {
  switch (cadence) {
    case "weekly":
      return "Weekly";
    case "fortnightly":
      return "Every 2 weeks";
    case "monthly":
      return "Monthly";
    case "quarterly":
      return "Every 3 months";
    default:
      return "Recurring";
  }
}

/**
 * The days an inferred payment is due, from the next one up to `until`. The next one is
 * always given, even when it is after `until`.
 *
 * `lastDate` is the latest payment seen, so a due date after it that has arrived with
 * nothing to show for it is still outstanding, not skipped. Card fees charged on the
 * last day of the month, say, only appear once that statement is imported. Rolling
 * such a payment on to next month the moment its day arrived dropped it from what is
 * coming up while it was still to be paid.
 *
 * So an outstanding payment stays due, shown as due today, until it is seen. Only once
 * it is more than `graceDays` late is it taken as skipped, and the one after forecast
 * instead. The ones that follow keep to their own days, however late this one is.
 */
export function datesForCadence(
  cadence: string,
  day: number,
  today: Date,
  lastDate: Date,
  graceDays: number,
  until: Date,
): Date[] {
  const advance = (date: Date): Date => {
    if (cadence === "weekly") return addDays(date, 7);
    if (cadence === "fortnightly") return addDays(date, 14);
    const months = cadence === "quarterly" ? 3 : 1;
    return withDayOfMonth(addMonthsNoOverflow(date, months), day);
  };

  const lapsed = addDays(today, -graceDays);
  let candidate = advance(lastDate);
  while (candidate < lapsed) {
    candidate = advance(candidate);
  }

  const dates = [candidate < today ? today : candidate];
  for (candidate = advance(candidate); candidate <= until; candidate = advance(candidate)) {
    dates.push(candidate);
  }
  return dates;
}

/**
 * The latest day a recurring payment was seen, however the bank worded it.
 *
 * Patterns are grouped by description, which misses the same charge worded another
 * way. That is how a pending card charge usually arrives ("STREAMCO*SUB +1800…" before
 * "STREAMCO SUBSCRIPTION 9.99 USD"), and without this a payment already made would be shown
 * as still due. A later charge on the same account that names the merchant and comes
 * within 35% of the usual amount counts as a sighting: the same test that stops an
 * inferred payment doubling up a scheduled one.
 */
export function lastSeenOn(
  key: string,
  typicalMinor: number,
  accountId: number,
  lastDate: Date,
  transactions: Array<{ accountId: number; occurredOn: Date; description: string; amountMinor: bigint }>,
): Date {
  const words = merchantWords(key);
  let seen = lastDate;

  for (const transaction of transactions) {
    if (transaction.accountId !== accountId) continue;

    const when = startOfDay(transaction.occurredOn);
    if (when <= seen) continue;

    const magnitude = Number(transaction.amountMinor < 0n ? -transaction.amountMinor : transaction.amountMinor);
    if (magnitude < typicalMinor * 0.65 || magnitude > typicalMinor * 1.35) continue;

    const text = normaliseDetectedDescription(transaction.description);
    if (words.some((word) => text.includes(word))) seen = when;
  }

  return seen;
}

function inferDay(transactions: Array<{ occurredOn: Date }>): number {
  const scores = new Map<number, number>();

  for (let candidate = 1; candidate <= 31; candidate += 1) {
    let score = 0;
    for (const transaction of transactions) {
      const lastDay = endOfMonth(transaction.occurredOn).getUTCDate();
      const expected = Math.min(candidate, lastDay);
      const difference = Math.abs(transaction.occurredOn.getUTCDate() - expected);
      if (difference <= 2) score += 3 - difference;
    }
    scores.set(candidate, score);
  }

  const best = Math.max(...scores.values());
  const candidates = [...scores.entries()]
    .filter(([, score]) => score === best)
    .map(([candidate]) => candidate);
  const lowest = Math.min(...candidates);
  return lowest >= 26 ? Math.max(...candidates) : lowest;
}

function chooseAccount(transactions: TransactionWithRelations[]) {
  const groups = new Map<number, TransactionWithRelations[]>();
  for (const transaction of transactions) {
    if (!transaction.account) continue;
    const group = groups.get(transaction.accountId) ?? [];
    group.push(transaction);
    groups.set(transaction.accountId, group);
  }

  const ordered = [...groups.values()].sort((a, b) => b.length - a.length);
  let preferred: { id: number; name: string } | null = null;

  for (const items of ordered) {
    const account = items[0]?.account;
    if (!account || !account.isActive) continue;
    if (account.type === "cheque" || account.type === "cash") {
      return account;
    }
    preferred ??= account;
  }

  return preferred;
}

function displayName(transactions: TransactionWithRelations[], key: string): string {
  const candidates = new Map<string, { label: string; count: number; lastDate: string }>();

  for (const transaction of transactions) {
    let description = transaction.description.replace(/\d{3,}/gu, " ");
    description = description.replace(/[^a-zA-Z ]+/gu, " ");
    description = description.replace(/\s+/gu, " ").trim();
    if (description === "") continue;

    const candidateKey = description.toLowerCase();
    const current = candidates.get(candidateKey) ?? {
      label: description,
      count: 0,
      lastDate: "",
    };
    current.count += 1;
    current.lastDate = toDateString(transaction.occurredOn);
    candidates.set(candidateKey, current);
  }

  if (candidates.size === 0) return titleCase(key);

  const winner = [...candidates.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return b.lastDate.localeCompare(a.lastDate);
  })[0];

  return titleCase(winner.label.toLowerCase());
}

/**
 * The payments that repeat, with the days each is expected from `today` to `until`. They
 * are worked out from the transactions up to `seenUntil`.
 */
async function detectRecurring(today: Date, until: Date, seenUntil: Date): Promise<DetectedItem[]> {
  const recentCutoff = addDays(today, -180);
  const [transactions, dismissedRows] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        type: { in: ["expense", "fee"] },
        status: { in: [...countedStatuses] },
        excludeFromReports: false,
        occurredOn: { gte: addDays(today, -365), lte: seenUntil },
      },
      include: { account: true, category: true },
      orderBy: { occurredOn: "asc" },
    }),
    prisma.dismissedRecurringPattern.findMany({ select: { pattern: true } }),
  ]);

  const groups = new Map<string, TransactionWithRelations[]>();
  const seen = new Set<string>();

  for (const transaction of transactions) {
    // Patterns come from cleared charges only: a pending one is often worded
    // differently and would split a payment into two half-seen patterns. Pending
    // charges still count as sightings below.
    if (transaction.status !== "posted") continue;

    const key = normaliseDetectedDescription(transaction.description);
    if (key === "") continue;

    const amount = transaction.amountMinor < 0n ? -transaction.amountMinor : transaction.amountMinor;
    const dedupe = `${toDateString(transaction.occurredOn)}|${key}|${amount}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    const group = groups.get(key) ?? [];
    group.push(transaction as TransactionWithRelations);
    groups.set(key, group);
  }

  const dismissed = new Set(dismissedRows.map((row) => row.pattern));

  const results: DetectedItem[] = [];

  for (const [key, items] of groups) {
    if (dismissed.has(key)) continue;

    const recent = items.filter((item) => item.occurredOn >= recentCutoff);
    if (recent.length < 3) continue;

    const dates = recent
      .map((item) => startOfDay(item.occurredOn))
      .sort((a, b) => a.getTime() - b.getTime());

    const months = new Set(dates.map((date) => dateKey(date).slice(0, 7)));
    if (months.size < 3) continue;

    const gaps: number[] = [];
    for (let index = 1; index < dates.length; index += 1) {
      gaps.push(Math.round((dates[index].getTime() - dates[index - 1].getTime()) / 86400000));
    }

    const cadence = inferCadence(gaps);
    if (!cadence) continue;

    const lastDate = dates[dates.length - 1];
    if (Math.round((today.getTime() - lastDate.getTime()) / 86400000) > 45) continue;

    const amounts = recent
      .map((item) => Number(item.amountMinor < 0n ? -item.amountMinor : item.amountMinor))
      .sort((a, b) => a - b);

    const day = inferDay(recent);
    const account = chooseAccount(recent);
    if (!account) continue;

    const last = recent[recent.length - 1];
    const category = last?.category ?? null;
    const typical = amounts[Math.floor((amounts.length - 1) / 2)];
    const seenOn = lastSeenOn(key, typical, account.id, lastDate, transactions);

    results.push({
      key,
      name: displayName(recent, key),
      amountMinor: typical,
      cadenceLabel: cadenceLabel(cadence),
      dates: datesForCadence(
        cadence,
        day,
        today,
        seenOn,
        inferredEventToleranceDays(cadenceLabel(cadence)),
        until,
      ).map(toDateString),
      accountId: account.id,
      accountName: account.name,
      category: category?.name ?? null,
      categoryColor: category?.color ?? null,
      categorySlug: category?.slug ?? null,
    });
  }

  results.sort((a, b) => a.dates[0].localeCompare(b.dates[0]) || a.name.localeCompare(b.name));
  return results;
}

function inferredEventToleranceDays(cadenceLabel: string): number {
  if (cadenceLabel === "Weekly") return 3;
  if (cadenceLabel === "Every 2 weeks") return 5;
  if (cadenceLabel === "Every 3 months") return 20;
  return 14;
}

/**
 * The one of `events` that a payment guessed from past ones already is, if any.
 *
 * A bill set against one account but paid from another is guessed on the account that
 * pays it, so a bill on another account counts too, when its amount is within a fifth.
 */
function sameAsInferred(
  item: DetectedItem,
  amount: bigint,
  date: Date,
  events: InternalEvent[],
): InternalEvent | undefined {
  const magnitude = Math.abs(Number(amount));
  const toleranceDays = inferredEventToleranceDays(item.cadenceLabel);
  const words = merchantWords(item.name);

  return events.find((event) => {
    const sameAccount = event.accountId === item.accountId;
    if (!sameAccount && event.toAccountId !== null) return false;
    // Money back from the same shop is not the payment.
    if (event.amountMinor > 0n) return false;

    const spread = sameAccount ? 0.35 : 0.2;
    const eventMagnitude = Math.abs(Number(event.amountMinor));
    if (eventMagnitude < Math.round(magnitude * (1 - spread))) return false;
    if (eventMagnitude > Math.round(magnitude * (1 + spread))) return false;

    const eventDate = startOfDay(fromDateKey(event.date));
    const days = Math.abs(Math.round((eventDate.getTime() - date.getTime()) / 86400000));
    if (days > toleranceDays) return false;

    const eventText = normaliseDetectedDescription(event.title);
    return words.some((word) => eventText.includes(word));
  });
}

/** How many days late a bill is still waited for: up to a week, and less when the next is close. */
function billGraceDays(daysApart: number): number {
  if (daysApart <= 7) return 3;
  if (daysApart <= 14) return 5;
  return 7;
}

/**
 * Keeps a bill or card payment that is due and has not been paid in the forecast.
 *
 * It used to stop coming off on its due date, paid or not. Now it is taken off today
 * until it is paid, or is so late that it counts as missed, so bills that are never
 * ticked off do not pile up. One entered for a later date comes off on that day instead.
 */
function carryUnpaid(event: InternalEvent, today: Date): InternalEvent {
  if (event.graceDays === undefined || event.transactionId !== undefined) return event;
  const daysLate = daysUntil(fromDateKey(event.date), today);
  if (daysLate < 0 || daysLate > event.graceDays) return event;
  if (daysLate === 0) return { ...event, outstanding: true };
  return { ...event, date: dateKey(today), dueOn: event.date, outstanding: true };
}

/** A transaction entered for a later date that no planned payment accounts for. */
function enteredEvent(movement: Movement): InternalEvent {
  const { account, toAccount, category } = movement;
  const isIncome = movement.amountMinor > 0n
    && ["income", "interest"].includes(movement.type)
    && !isDebtAccount(account.type);
  const isTransfer = toAccount !== null || movement.type === "transfer";

  return {
    date: movement.date,
    title: movement.title,
    kind: isCardPayment(movement) ? "credit_card" : isTransfer ? "transfer" : isIncome ? "income" : "transaction",
    referenceId: `transaction:${movement.transactionId}`,
    amountMinor: movement.amountMinor,
    accountId: account.id,
    accountName: account.name,
    toAccountId: toAccount?.id ?? null,
    toAccountName: toAccount?.name ?? null,
    category: category?.name ?? null,
    categoryColor: category?.color ?? null,
    categorySlug: category?.slug ?? null,
    status: "entered",
    confirmed: true,
    transactionId: movement.transactionId,
    excludeFromBudget: movement.excludeFromBudget,
  };
}

/** Balances as they were before `payment` reached the card it went to. */
function beforeCardPayment(balances: Map<number, bigint>, payment: Movement): Map<number, bigint> {
  if (!payment.toAccount || !payment.arrived) return balances;
  const cardId = payment.toAccount.id;
  // The payment is money leaving its own account, so below zero.
  return new Map(balances).set(cardId, (balances.get(cardId) ?? 0n) + payment.amountMinor);
}

/**
 * Balances without what was bought on the card on `dueOn` or later, which is for the
 * payment after. Left in, it would make a late payment look like it fell short.
 */
function withoutLaterPurchases(
  balances: Map<number, bigint>,
  cardId: number,
  dueOn: string,
  landed: Movement[],
): Map<number, bigint> {
  const later = landed
    .filter((movement) => movement.account.id === cardId && movement.date >= dueOn)
    .reduce((total, movement) => total + movement.amountMinor, 0n);
  return new Map(balances).set(cardId, (balances.get(cardId) ?? 0n) - later);
}

/**
 * The card payment to forecast, given what has been entered for later dates and what has
 * landed, or the same payment as `alreadyPaid` when one transaction has paid it.
 *
 * `plan` works the payment out from the entered transactions and balances it is handed.
 * Money paid towards the card changes what is left to pay, so each transaction is
 * compared with the payment there would be without it. One that is that payment, or
 * failing that one that pays more than it asks for, is taken out of its set.
 *
 * Failing both, all the money paid to the card for this due date is added up and taken
 * off what it asked for. What is left, if anything, is still to be paid. The usual amount
 * is only a guess, so within a fifth of it is near enough.
 *
 * Whichever it is, `paidSoFar` names every transaction that has gone towards it.
 */
function planCardPayment(
  due: CardDue,
  plan: (entered: Movement[], balances: Map<number, bigint>) => InternalEvent | null,
  balancesToday: Map<number, bigint>,
  entered: Set<Movement>,
  landed: Set<Movement>,
  allLanded: Movement[],
): { event: InternalEvent | null; alreadyPaid: InternalEvent | null } {
  const balances = withoutLaterPurchases(balancesToday, due.cardId, due.dueOn, allLanded);
  const candidates = [...entered, ...landed].flatMap((movement) => {
    const planned = entered.has(movement)
      ? plan([...entered].filter((other) => other !== movement), balances)
      : plan([...entered], beforeCardPayment(balances, movement));
    return planned ? { planned, movement } : [];
  });
  const bestBy = (scoreOf: (planned: InternalEvent, movement: Movement) => number | null) =>
    candidates
      .flatMap(({ planned, movement }) => {
        const score = scoreOf(planned, movement);
        return score === null ? [] : { planned, movement, score };
      })
      .sort((a, b) => a.score - b.score)
      .at(0);
  const best = bestBy(samePaymentScore)
    ?? bestBy((planned, movement) => largerCardPaymentScore(planned, movement, due.today));

  const isPart = (movement: Movement) => paidTowardsCard(due, movement);
  const landedParts = allLanded.filter(isPart);
  const enteredParts = [...entered].filter(isPart);
  // Money going out is below zero, and these totals are not.
  const totalOf = (movements: Movement[]) =>
    movements.reduce((total, movement) => total - movement.amountMinor, 0n);
  const askedBefore = (paid: Movement[]) =>
    plan([...entered].filter((movement) => !isPart(movement)), paid.reduce(beforeCardPayment, balances));
  const paidSoFar = (title: string, askedMinor: bigint, paid: Movement[]): PaidSoFar => {
    // A planned transfer to the card is a payment of its own, so what it paid is left out.
    const movements = paid.filter((movement) => landed.has(movement));
    const byTransfers = totalOf(paid) - totalOf(movements);
    return { title, dueOn: due.dueOn, askedMinor: maxBigInt(0n, askedMinor - byTransfers), movements };
  };
  const partPaid = (planned: InternalEvent): InternalEvent =>
    ({ ...planned, paidSoFar: paidSoFar(planned.title, totalOf(landedParts), landedParts) });
  const fullyPaid = (planned: InternalEvent, transactionId: number, paid: Movement[]): InternalEvent => {
    const asked = -(askedBefore(paid) ?? planned).amountMinor;
    // What is entered for later is listed by itself, so it was not for these to pay.
    const askedMinor = maxBigInt(asked - totalOf(enteredParts), minBigInt(asked, totalOf(paid)));
    return { ...planned, transactionId, paidSoFar: paidSoFar(planned.title, askedMinor, paid) };
  };

  if (best && entered.delete(best.movement)) {
    return { event: asEntered(partPaid(best.planned), best.movement), alreadyPaid: null };
  }
  if (best) {
    const paid = [...new Set([best.movement, ...landedParts])];
    const alreadyPaid = fullyPaid(best.planned, best.movement.transactionId, paid);
    landed.delete(best.movement);
    return { event: null, alreadyPaid };
  }

  const asked = askedBefore(landedParts);
  if (!asked) return { event: null, alreadyPaid: null };

  // Both are money going out, so below zero.
  const left = asked.amountMinor + totalOf([...landedParts, ...enteredParts]);
  const nearEnough = asked.paymentStrategy === "median" ? asked.amountMinor / 5n : 0n;
  if (left < nearEnough) return { event: { ...partPaid(asked), amountMinor: left }, alreadyPaid: null };

  const [largest] = [...landedParts].sort((a, b) => Number(a.amountMinor - b.amountMinor));
  return { event: null, alreadyPaid: largest ? fullyPaid(asked, largest.transactionId, landedParts) : null };
}

/**
 * The first day money paid to a card is for the payment on `dueDate`.
 *
 * That is a week after the due date before it, since money in that week can still be a
 * late one. A card paid in full asks for what it owes, and early money is off that
 * already, so only the week before counts. Any longer would hide what was bought since.
 */
function cardPaymentsCountFrom(strategy: PaymentStrategy, lastDueDate: Date, dueDate: Date): string {
  return dateKey(
    strategy === "full_balance" ? addDays(dueDate, -samePaymentDays) : addDays(lastDueDate, samePaymentDays + 1),
  );
}

/**
 * Everything expected to move money between `from` and `to`: what is planned, what past
 * payments suggest, and what you have entered for a later date.
 *
 * Planned payments are read for a week either side of the range as well. One entered on
 * another day moves there, which can take it into the range or out of it.
 *
 * A bill that went out before it was due is out of today's balances already, so it is
 * returned under `alreadyPaid` and not as an event. So is a card payment that went out.
 *
 * A bill or card payment that is overdue is listed today when the range includes today,
 * and otherwise on the day it was due.
 *
 * Guesses are given from `guessFrom` on. When that is before today they go only by what
 * was paid before that day, so they can be compared with what was paid since.
 */
async function buildEvents(
  today: Date,
  from: Date,
  to: Date,
  balances: Map<number, bigint>,
  accounts: Array<{ id: number; name: string; type: string; isActive: boolean }>,
  guessFrom: Date,
): Promise<{ events: InternalEvent[]; alreadyPaid: InternalEvent[] }> {
  const planned: InternalEvent[] = [];
  const earlier: InternalEvent[] = [];
  // Bills paid, skipped or given up on. No guess may stand in for one of these.
  const closed: InternalEvent[] = [];
  const readFrom = addDays(from < today ? from : today, -samePaymentDays);
  const readTo = addDays(to, samePaymentDays);
  // Something paid this week can be for a bill due a week before that, and whether that
  // bill is still open depends on what was paid in the week before it.
  const earlierFrom = addDays(readFrom, -samePaymentDays);

  const [
    occurrences, commitments, incomeOccurrences, cardDetails, detected, futureEntries, landedEntries,
    usedCards,
  ] = await Promise.all([
    prisma.recurringOccurrence.findMany({
      where: {
        dueDate: { gte: earlierFrom, lte: readTo },
        recurringPayment: { isActive: true, deletedAt: null },
      },
      include: {
        recurringPayment: {
          include: { account: true, transferToAccount: true, category: true },
        },
      },
      orderBy: { dueDate: "asc" },
    }),
    prisma.commitment.findMany({
      where: {
        status: { in: ["unpaid", "paid"] },
        deletedAt: null,
        dueDate: { gte: earlierFrom, lte: readTo },
      },
      include: { account: true, category: true },
      orderBy: { dueDate: "asc" },
    }),
    prisma.incomeOccurrence.findMany({
      where: {
        status: "expected",
        expectedDate: { gte: readFrom, lte: readTo },
        incomeSource: { isActive: true },
      },
      include: { incomeSource: { include: { account: true, category: true } } },
      orderBy: { expectedDate: "asc" },
    }),
    prisma.creditCardDetail.findMany({
      where: { nextPaymentDueDate: { not: null } },
      include: { account: true },
    }),
    detectRecurring(guessFrom, readTo, guessFrom < today ? addDays(guessFrom, -1) : today),
    futureMovements(accounts, today, readTo),
    // Money paid to a card counts for up to a month, from the due date before.
    landedPayments(accounts, addMonthsNoOverflow(readFrom, -1), today),
    cardsInUse(accounts, today),
  ]);

  const slotKey = (paymentId: number, date: Date) => `${paymentId}:${dateKey(date)}`;
  const slots = new Set(
    occurrences.map((item) => slotKey(item.recurringPaymentId, item.scheduledDate ?? item.dueDate)),
  );

  for (const occurrence of occurrences) {
    const payment = occurrence.recurringPayment;
    if (!payment.account) continue;

    const beneficiary = metadataBeneficiary(payment.metadata);
    const isTransfer = payment.transferToAccountId !== null || beneficiary !== null;
    const slot = occurrence.scheduledDate ?? occurrence.dueDate;
    const slotBefore = advanceFrequency(
      payment.frequency,
      slot,
      -Math.max(1, payment.intervalCount),
      payment.intervalDays,
    );
    const daysApart = daysUntil(slotBefore, slot);

    const bill: InternalEvent = {
      date: toDateString(occurrence.dueDate),
      title: payment.name,
      kind: isTransfer ? "transfer" : "recurring",
      referenceId: occurrence.id,
      amountMinor: -(occurrence.amountMinor < 0n ? -occurrence.amountMinor : occurrence.amountMinor),
      accountId: payment.accountId,
      accountName: payment.account.name,
      toAccountId: payment.transferToAccountId,
      toAccountName: payment.transferToAccount?.name ?? beneficiary,
      category: payment.category?.name ?? null,
      categoryColor: payment.category?.color ?? null,
      categorySlug: payment.category?.slug ?? null,
      status: "scheduled",
      confirmed: true,
      graceDays: billGraceDays(daysApart),
    };
    if (occurrence.status === "scheduled" && occurrence.dueDate >= readFrom) planned.push(bill);
    else {
      closed.push(bill);
      // One marked paid with no transaction to its name may still be what was paid for.
      if (occurrence.status !== "skipped" && occurrence.transactionId === null) earlier.push(bill);
    }

    // A weekly bill added today has no record of last week's, which a payment made a few
    // days ago is more likely to be for.
    if (daysApart <= 2 * samePaymentDays && !slots.has(slotKey(payment.id, slotBefore))) {
      earlier.push({ ...bill, date: dateKey(slotBefore) });
    }
  }

  for (const commitment of commitments) {
    if (!commitment.account) continue;
    const amount = commitment.amountMinor < 0n ? -commitment.amountMinor : commitment.amountMinor;

    const bill: InternalEvent = {
      date: toDateString(commitment.dueDate),
      title: commitment.description,
      kind: commitment.transferToAccountId !== null ? "transfer" : "commitment",
      referenceId: commitment.id,
      amountMinor: -amount,
      accountId: commitment.accountId,
      accountName: commitment.account.name,
      toAccountId: commitment.transferToAccountId,
      toAccountName: null,
      category: commitment.category?.name ?? null,
      categoryColor: commitment.category?.color ?? null,
      categorySlug: commitment.category?.slug ?? null,
      status: "unpaid",
      confirmed: true,
      graceDays: samePaymentDays,
    };
    if (commitment.status === "unpaid" && commitment.dueDate >= readFrom) planned.push(bill);
    else {
      closed.push(bill);
      if (commitment.transactionId === null) earlier.push(bill);
    }
  }

  for (const occurrence of incomeOccurrences) {
    const source = occurrence.incomeSource;
    if (!source || !source.account) continue;

    planned.push({
      date: toDateString(occurrence.expectedDate),
      title: `${source.name} expected`,
      kind: "income",
      referenceId: occurrence.id,
      amountMinor: occurrence.expectedAmountMinor < 0n
        ? -occurrence.expectedAmountMinor
        : occurrence.expectedAmountMinor,
      accountId: source.accountId,
      accountName: source.account.name,
      toAccountId: null,
      toAccountName: null,
      category: source.category?.name ?? null,
      categoryColor: source.category?.color ?? null,
      categorySlug: source.category?.slug ?? null,
      status: "expected",
      confirmed: false,
    });
  }

  const unclaimed = new Set(futureEntries);
  const landed = new Set(landedEntries);
  const claims = claimPayments(planned, earlier, unclaimed, landed);
  const alreadyPaid: InternalEvent[] = claims.alreadyPaid;
  const stillToPay = (event: InternalEvent) => (to < today ? event : carryUnpaid(event, today));
  const events = claims.events.map((event) => {
    const paidBy = claims.paid.get(event);
    return paidBy === undefined ? stillToPay(event) : { ...event, paidBy };
  });

  const defaultPaymentAccount = accounts.find(
    (account) => account.type === "cheque" && account.isActive,
  );

  for (const detail of cardDetails) {
    if (!detail.account || !detail.account.isActive || !detail.nextPaymentDueDate) continue;

    const strategy = detail.paymentStrategy === "statement" || detail.paymentStrategy === "full_balance"
      ? detail.paymentStrategy
      : "minimum";
    const dueDate = startOfDay(detail.nextPaymentDueDate);
    const paymentAccount =
      accounts.find(
        (account) => account.id === detail.paymentAccountId && account.isActive,
      ) ?? defaultPaymentAccount;

    if (!paymentAccount) continue;

    const cardName = detail.account.name;

    if (dueDate >= readFrom && dueDate <= readTo) {
      const dueBefore = withDayOfMonth(addMonthsNoOverflow(dueDate, -1), detail.paymentDueDay);
      const due = {
        cardId: detail.accountId,
        dueOn: dateKey(dueDate),
        countsFrom: cardPaymentsCountFrom(strategy, dueBefore, dueDate),
        today: dateKey(today),
      };
      const payment = planCardPayment(due, (counted, held) => {
        const amount = creditCardPaymentAmount(
          detail,
          strategy,
          dateKey(dueDate),
          held,
          events,
          dateKey(today),
          counted,
        );
        if (amount <= 0n) return null;

        return {
          date: dateKey(dueDate),
          title: strategy === "full_balance" ? "Credit card payoff" : "Credit card payment due",
          kind: "credit_card",
          referenceId: detail.id,
          amountMinor: -amount,
          accountId: paymentAccount.id,
          accountName: paymentAccount.name,
          toAccountId: detail.accountId,
          toAccountName: cardName,
          category: "Credit card",
          categoryColor: "#a65a4a",
          categorySlug: "financial.credit_card_payment",
          status: strategy === "full_balance" ? "planned" : "due",
          confirmed: strategy === "full_balance",
          paymentStrategy: strategy,
          graceDays: samePaymentDays,
        };
      }, balances, unclaimed, landed, landedEntries);
      if (payment.event) events.push(stillToPay(payment.event));
      if (payment.alreadyPaid) alreadyPaid.push(payment.alreadyPaid);
    }

    const dueDay = detail.paymentDueDay ?? dueDate.getUTCDate();
    // The payment due next, which is a later one once the saved date has passed.
    const upcoming = monthlyDateFrom(dueDate, dueDay, today);
    const typical = await typicalCreditCardPayment(detail, today);

    let nextDueDate = dueDate;
    let lastDueDate = dueDate;
    // What will be bought on a card in use before the payments estimated so far. They pay
    // for that, so without it each one would look like money the card has in credit.
    let stillToBuy = 0n;
    let guard = 0;
    while (nextDueDate < readFrom && guard < 24) {
      lastDueDate = nextDueDate;
      nextDueDate = nextMonthOnDay(nextDueDate, dueDay);
      guard += 1;
    }

    while (nextDueDate <= readTo && guard < 48) {
      // A card that pays in full does so on the payment due next, and on one missed this week,
      // whether or not the new statement is in. What came before is over, so it stays a guess.
      const paysInFull = strategy === "full_balance"
        && nextDueDate <= upcoming
        && daysUntil(nextDueDate, today) <= samePaymentDays;
      if (nextDueDate > dueDate && nextDueDate >= readFrom && (typical > 0 || paysInFull)) {
        const dueOn = dateKey(nextDueDate);
        const lastDueOn = dateKey(lastDueDate);
        const usual = BigInt(Math.abs(typical));
        // While a card is in use, more will be bought on it before a payment this far off,
        // so what it owes by now says little and the usual amount is asked for.
        const moreToCome = usedCards.has(detail.accountId) && daysUntil(today, nextDueDate) > samePaymentDays;
        const due = {
          cardId: detail.accountId,
          dueOn,
          countsFrom: cardPaymentsCountFrom(moreToCome ? "median" : strategy, lastDueDate, nextDueDate),
          today: dateKey(today),
        };
        const boughtBefore = stillToBuy;
        const payment = planCardPayment(due, (counted, held) => {
          const balanceWith = (movements: Movement[]) =>
            projectedCardBalance(detail.accountId, dueOn, held, events, dateKey(today), movements) - boughtBefore;
          const balance = balanceWith(counted);
          const outstanding = owedMinor(balance);
          // The payment before this one covers what was entered ahead of it.
          const outstandingBefore = owedMinor(balanceWith(counted.filter((movement) =>
            movement.date < lastDueOn
            || (movement.date === lastDueOn && movement.toAccount?.id === detail.accountId))));
          // Otherwise never project a repayment larger than what the card is expected to
          // owe, and project nothing at all while it is paid up or in credit.
          const upToUsual = (owed: bigint) =>
            moreToCome ? maxBigInt(0n, usual - maxBigInt(0n, balance)) : minBigInt(usual, owed);
          // A card paid in full also pays what you entered since, on top of the usual amount.
          const estimate = strategy === "full_balance"
            ? upToUsual(outstandingBefore) + outstanding - outstandingBefore
            : upToUsual(outstanding);
          // With more to come, the usual amount stands until the card owes that much.
          const isPayoff = paysInFull && outstanding >= estimate;
          const amount = isPayoff ? outstanding : estimate;
          if (amount <= 0n) return null;

          return {
            date: dueOn,
            title: isPayoff ? "Credit card payoff" : "Credit card repayment (recent median)",
            kind: "credit_card",
            referenceId: `credit-card-estimate:${detail.id}:${dueOn}`,
            amountMinor: -amount,
            accountId: paymentAccount.id,
            accountName: paymentAccount.name,
            toAccountId: detail.accountId,
            toAccountName: cardName,
            category: "Credit card",
            categoryColor: "#a65a4a",
            categorySlug: "financial.credit_card_payment",
            status: isPayoff ? "planned" : "estimated",
            confirmed: isPayoff,
            paymentStrategy: isPayoff ? strategy : "median",
            graceDays: samePaymentDays,
          };
        }, balances, unclaimed, landed, landedEntries);
        if (payment.event) events.push(stillToPay(payment.event));
        if (payment.alreadyPaid) alreadyPaid.push(payment.alreadyPaid);
        if (moreToCome) stillToBuy += usual;
      }

      lastDueDate = nextDueDate;
      nextDueDate = nextMonthOnDay(nextDueDate, dueDay);
      guard += 1;
    }
  }

  // A payment worked out from past ones is only a guess, so when you have entered it the
  // guess is dropped and the transaction is listed as itself.
  const unguessed = new Set(unclaimed);

  for (const item of detected) {
    const amount = BigInt(-Math.abs(item.amountMinor));
    // Looked for among what is already paid or closed too, or the guess would take its place.
    const known = [...events, ...alreadyPaid, ...closed];
    const guesses: InternalEvent[] = [];

    for (const date of item.dates) {
      const day = startOfDay(fromDateKey(date));
      if (day < readFrom || day > readTo) continue;

      const same = sameAsInferred(item, amount, day, known);
      // A bill has a schedule of its own, so guessing on would outlive its end date.
      if (same?.kind === "recurring" || same?.kind === "transfer") break;
      if (same) continue;

      guesses.push({
        date,
        title: item.name,
        kind: "detected",
        cadenceLabel: item.cadenceLabel,
        referenceId: `detected:${item.key}:${date}`,
        patternKey: item.key,
        amountMinor: amount,
        accountId: item.accountId,
        accountName: item.accountName,
        toAccountId: null,
        toAccountName: null,
        category: item.category,
        categoryColor: item.categoryColor,
        categorySlug: item.categorySlug,
        status: "inferred",
        confirmed: false,
        // One is only listed today while nothing has been seen to pay it.
        outstanding: date === dateKey(today),
      });
    }

    // Each entered one replaces the guess nearest to it, so next week's leaves this week's.
    const replaced = new Set<InternalEvent>();
    const replacements = guesses
      .flatMap((guess) => {
        const day = startOfDay(fromDateKey(guess.date));
        return [...unguessed]
          .filter(
            (movement) =>
              sameAsInferred(item, amount, day, [enteredEvent(movement)])
              || samePaymentScore(guess, movement) !== null,
          )
          .map((movement) => ({
            guess,
            movement,
            days: Math.abs(daysUntil(day, fromDateKey(movement.date))),
          }));
      })
      .sort((a, b) => a.days - b.days);
    for (const { guess, movement } of replacements) {
      if (replaced.has(guess) || !unguessed.delete(movement)) continue;
      replaced.add(guess);
    }

    events.push(...guesses.filter((guess) => !replaced.has(guess)));
  }

  for (const movement of unclaimed) events.push(enteredEvent(movement));

  const fromKey = dateKey(from);
  const toKey = dateKey(to);
  const inOrder = (a: InternalEvent, b: InternalEvent) =>
    a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  return {
    events: events.filter((event) => event.date >= fromKey && event.date <= toKey).sort(inOrder),
    alreadyPaid: alreadyPaid.sort(inOrder),
  };
}

function mapEvent(event: InternalEvent): ForecastEvent {
  return {
    date: event.date,
    title: event.title,
    kind: event.kind,
    reference_id: event.referenceId,
    amount_minor: toMoney(event.amountMinor),
    account_id: event.accountId,
    account_name: event.accountName,
    to_account_id: event.toAccountId,
    to_account_name: event.toAccountName,
    category: event.category,
    category_color: event.categoryColor,
    category_slug: event.categorySlug ?? null,
    status: event.status,
    confirmed: event.confirmed,
    cadence_label: event.cadenceLabel,
    pattern_key: event.patternKey,
    payment_strategy: event.paymentStrategy,
    transaction_id: event.transactionId,
    paid_by: event.paidBy,
    exclude_from_budget: event.excludeFromBudget,
    due_on: event.dueOn,
    paid_so_far: event.paidSoFar && {
      title: event.paidSoFar.title,
      due_on: event.paidSoFar.dueOn,
      asked_minor: toMoney(event.paidSoFar.askedMinor),
      transactions: event.paidSoFar.movements.map((movement) => ({
        id: movement.transactionId,
        amount_minor: toMoney(-movement.amountMinor),
      })),
    },
  };
}

export async function resolveForecastRange(searchParams: URLSearchParams): Promise<{ from: Date; to: Date }> {
  const now = startOfDay(new Date());
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  let from = fromParam && /^\d{4}-\d{2}-\d{2}/.test(fromParam)
    ? startOfDay(fromDateKey(fromParam.slice(0, 10)))
    : now;
  let to = toParam && /^\d{4}-\d{2}-\d{2}/.test(toParam)
    ? startOfDay(fromDateKey(toParam.slice(0, 10)))
    : addDays(from, 30);

  const settings = await prisma.setting.findFirst();
  const payday = nextPaydayDetails(to, settings?.paydayDay ?? 25).nominalDate;

  if (payday > to) to = payday;
  if (to < from) [from, to] = [to, from];

  return { from, to };
}

export async function buildForecast(
  fromInput: Date,
  toInput: Date,
  asOf: Date = new Date(),
  guessFrom: Date = asOf,
): Promise<ForecastData> {
  let from = startOfDay(fromInput);
  let to = startOfDay(toInput);

  if (to < from) [from, to] = [to, from];
  if (Math.round((to.getTime() - from.getTime()) / 86400000) > 400) {
    to = addDays(from, 400);
  }

  const asOfDay = startOfDay(asOf);
  const asOfKey = dateKey(asOfDay);
  const settingsPromise = prisma.setting.findFirst();
  const accountsPromise = prisma.account.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: { sortOrder: "asc" },
  });
  await materialiseSchedules(addDays(to, samePaymentDays));
  await settleReceivedIncome(asOfDay);
  const [settings, accounts] = await Promise.all([settingsPromise, accountsPromise]);

  const balances = await accountBalances(accounts, asOfDay);
  const chequeIds = accounts.filter((account) => account.type === "cheque").map((account) => account.id);
  const cashIds = accounts
    .filter((account) => account.type === "cheque" || account.type === "cash")
    .map((account) => account.id);
  const liquidIds = accounts
    .filter(
      (account) =>
        (account.type === "cheque" || account.type === "cash" || account.type === "savings")
        && !account.isReserved,
    )
    .map((account) => account.id);

  const startingMain = sumBalances(balances, chequeIds);
  const { events, alreadyPaid } = await buildEvents(
    asOfDay, from, to, balances, accounts, startOfDay(guessFrom),
  );

  // Only days after today are replayed onto balances: what has already happened is in
  // the balance the account reports. A payment listed today that nothing has been seen to
  // pay has not happened, so it still has to come off.
  const eventsByDate = new Map<string, InternalEvent[]>();
  for (const event of events) {
    if (event.date <= asOfKey && !event.outstanding) continue;
    const group = eventsByDate.get(event.date) ?? [];
    group.push(event);
    eventsByDate.set(event.date, group);
  }

  /**
   * What the window commits to, counted over the whole of it.
   *
   * These totals used to be added up inside the day loop below, which replays only
   * the days still to come. For the cash flow page the window starts today so it made
   * no difference, but the budget asks for a whole month, and by the end of one the
   * figure had quietly shrunk to whatever was left after today — a budget's reserved
   * amount falling towards zero as the month went on, however much was still owed.
   */
  let committedOutflows = 0n;
  let inferredOutflows = 0n;

  for (const event of events) {
    if (event.amountMinor >= 0n) continue;
    if (event.kind === "income" || event.kind === "credit_card") continue;
    const magnitude = -event.amountMinor;
    if (event.kind === "detected") inferredOutflows += magnitude;
    committedOutflows += magnitude;
  }

  const daily: ForecastDay[] = [];
  let projectedInflows = 0n;
  let projectedOutflows = 0n;
  let expectedIncome = 0n;
  let minimum: bigint | null = null;
  let minimumDate: string | null = null;
  let shortfall: { date: string; balance_minor: number } | null = null;

  for (let cursor = from; cursor <= to; cursor = addDays(cursor, 1)) {
    const day = dateKey(cursor);
    const dayEvents = eventsByDate.get(day) ?? [];
    let inflow = 0n;
    let outflow = 0n;

    for (const event of dayEvents) {
      if (event.accountId !== null) {
        balances.set(event.accountId, (balances.get(event.accountId) ?? 0n) + event.amountMinor);
      }
      if (event.toAccountId !== null) {
        balances.set(
          event.toAccountId,
          (balances.get(event.toAccountId) ?? 0n) + (event.amountMinor < 0n ? -event.amountMinor : event.amountMinor),
        );
      }

      if (event.accountId !== null && chequeIds.includes(event.accountId)) {
        if (event.amountMinor > 0n) {
          inflow += event.amountMinor;
          if (event.kind === "income") {
            expectedIncome += event.amountMinor;
          } else {
            projectedInflows += event.amountMinor;
          }
        } else {
          outflow += -event.amountMinor;
          projectedOutflows += -event.amountMinor;
        }
      }

    }

    const main = sumBalances(balances, chequeIds);
    const cash = sumBalances(balances, cashIds);
    const liquid = sumBalances(balances, liquidIds);

    if (minimum === null || main < minimum) {
      minimum = main;
      minimumDate = day;
    }

    if (shortfall === null && main < 0n) {
      shortfall = { date: day, balance_minor: toMoney(main) };
    }

    daily.push({
      date: day,
      label: dayLabel(cursor),
      main_balance_minor: toMoney(main),
      cash_balance_minor: toMoney(cash),
      liquid_balance_minor: toMoney(liquid),
      inflow_minor: toMoney(inflow),
      outflow_minor: toMoney(outflow),
      events_count: dayEvents.length,
    });
  }

  const alerts: DashboardAlert[] = [];

  if (minimum !== null && minimum < 0n) {
    alerts.push({
      type: "low_balance",
      severity: "danger",
      date: minimumDate ?? dateKey(from),
      message: `Projected shortfall of ${moneyMessage(minimum)} in your main account.`,
    });
  }

  return {
    from: dateKey(from),
    to: dateKey(to),
    currency: settings?.currency ?? "ZAR",
    starting_main_minor: toMoney(startingMain),
    ending_main_minor: daily.length === 0 ? null : daily[daily.length - 1].main_balance_minor,
    minimum_main_minor: minimum === null ? null : toMoney(minimum),
    minimum_date: minimumDate,
    projected_inflows_minor: toMoney(projectedInflows),
    projected_outflows_minor: toMoney(projectedOutflows),
    committed_outflows_minor: toMoney(committedOutflows),
    inferred_outflows_minor: toMoney(inferredOutflows),
    expected_income_minor: toMoney(expectedIncome),
    shortfall,
    alerts,
    daily,
    events: events.map(mapEvent),
    already_paid: alreadyPaid.map(mapEvent),
  };
}

/** One thing we expected to go out: a forecast event, or an obligation already marked paid. */
interface ExpectedOutflow {
  date: string;
  title: string;
  kind: string;
  referenceId: string;
  forecastMinor: number;
  accountId: number | null;
  accountName: string | null;
  toAccountName: string | null;
  /** The transactions known to be it: what an obligation points at, or a card payment's parts. */
  linkedTransactionIds: number[];
  /** True when this came from an obligation that is already marked paid. */
  settled: boolean;
  /** True when it was entered for a later date, so nothing that has happened is it. */
  entered: boolean;
  /** What the bank calls it every time, for one guessed from past payments. */
  patternKey?: string;
  /** How many days from its own a transaction can be and still be it. */
  matchDays: number;
  /** The last day it is waited for. After that it is missed. */
  waitUntil: string;
}

/**
 * How well a transaction fits a payment we expected, lowest first, or null when it is not it.
 *
 * It needs a word of the name in common, or the exact amount from the same account. Going
 * by a similar amount alone would take the week's groceries for a bill nobody paid.
 */
function expectedPaymentScore(
  expected: ExpectedOutflow,
  transaction: { accountId: number; occurredOn: Date; description: string; amountMinor: bigint },
): number | null {
  const days = Math.abs(daysUntil(fromDateKey(expected.date), startOfDay(transaction.occurredOn)));
  if (days > expected.matchDays) return null;

  const gap = Math.abs(Math.abs(Number(transaction.amountMinor)) - expected.forecastMinor);
  const sameAccount = expected.accountId === null || expected.accountId === transaction.accountId;
  // Worded the same as every time before, it is the same payment whatever it came to.
  const repeats = normaliseDetectedDescription(transaction.description) === expected.patternKey;
  const named = repeats || sharesName(expected, transaction.description);
  // One marked paid by hand did happen, so its amount can be further off.
  const spread = expected.settled ? 0.6 : 0.35;
  if (!repeats && gap > Math.round(expected.forecastMinor * spread)) return null;
  if (!named && (gap > 0 || !sameAccount || expected.patternKey !== undefined)) return null;

  return days * 100_000 + gap + (sameAccount ? 0 : 500_000) - (named ? 400_000 : 0);
}

/**
 * Compares what was expected to go out between `from` and `to` with what did.
 *
 * Only bills, card payments, planned transfers and regular payments are compared. All
 * other spending was never expected, so it is added up and left out of the comparison.
 * So is what is still waited for, and what you marked paid with no transaction to show it.
 *
 * A payment belongs to the range when it was made in it, whenever it was due. One not
 * seen belongs to it when it was due in it.
 */
export async function buildReconciliation(fromInput: Date, toInput: Date): Promise<ReconciliationData> {
  let from = startOfDay(fromInput);
  let to = startOfDay(toInput);
  const today = startOfDay(new Date());

  if (to < from) [from, to] = [to, from];

  // What was paid in the range can be for a bill due the week before it, or towards a card
  // due up to a month after. Guesses start with the range, to go by what was known then.
  const forecast = await buildForecast(
    addDays(from, -samePaymentDays),
    addMonthsNoOverflow(to, 1),
    today,
    from < today ? from : today,
  );

  const inRange = { gte: from, lte: to };
  const dueOrPaidInRange = [
    { transactionId: null, dueDate: inRange },
    { transaction: { occurredOn: inRange } },
  ];
  const [actualRows, settledOccurrences, settledCommitments] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        // One entered for a later date has not happened yet. It is in the forecast.
        occurredOn: { gte: from, lte: to < today ? to : today },
        type: { in: ["expense", "fee", "transfer"] },
        direction: "debit",
        status: { in: [...countedStatuses] },
        excludeFromReports: false,
      },
      include: { account: true, category: true },
      orderBy: { occurredOn: "asc" },
    }),
    // Obligations already marked paid drop out of the forecast, so without these the
    // transactions behind them look like spending nobody planned for.
    prisma.recurringOccurrence.findMany({
      where: { status: "paid", recurringPayment: { deletedAt: null }, OR: dueOrPaidInRange },
      include: { recurringPayment: { include: { account: true, transferToAccount: true } } },
      orderBy: { dueDate: "asc" },
    }),
    prisma.commitment.findMany({
      where: { status: "paid", deletedAt: null, OR: dueOrPaidInRange },
      include: { account: true, transferToAccount: true },
      orderBy: { dueDate: "asc" },
    }),
  ]);

  const isInRange = (day: string) => day >= dateKey(from) && day <= dateKey(to);
  const isLinked = (id: number | null | undefined): id is number => id !== null && id !== undefined;
  /** The day it was due or, when that is outside the range, the day it was paid. */
  const dayFor = (dueOn: string, transactionIds: number[]) => {
    if (isInRange(dueOn)) return dueOn;
    const paid = actualRows.findLast((row) => transactionIds.includes(row.id));
    return paid ? dateKey(paid.occurredOn) : dueOn;
  };

  const expectedOutflows: ExpectedOutflow[] = [];
  // One transaction stands for one payment, and a bill that names it comes first.
  const free = new Set(actualRows.map((row) => row.id));
  for (const { transactionId } of [...settledOccurrences, ...settledCommitments]) {
    if (isLinked(transactionId)) free.delete(transactionId);
  }

  const paidOutflow = (
    event: ForecastEvent,
    ids: number[],
    { title = event.title, dueOn = event.date, askedMinor = Math.abs(event.amount_minor) } = {},
  ) => {
    for (const id of ids) free.delete(id);
    const date = dayFor(dueOn, ids);
    expectedOutflows.push({
      date,
      title,
      kind: event.kind,
      referenceId: `already-paid:${ids[0]}`,
      forecastMinor: askedMinor,
      accountId: event.account_id,
      accountName: event.account_name,
      toAccountName: event.to_account_name,
      linkedTransactionIds: ids,
      settled: false,
      entered: false,
      matchDays: samePaymentDays,
      waitUntil: date,
    });
  };

  // One paid outside the range has nothing here to match, and is no longer waited for.
  for (const event of forecast.already_paid) {
    if (event.paid_so_far) continue;
    if (isLinked(event.transaction_id) && free.has(event.transaction_id)) paidOutflow(event, [event.transaction_id]);
  }

  for (const event of [...forecast.already_paid, ...forecast.events]) {
    if (!event.paid_so_far) continue;
    const { title, due_on: dueOn, asked_minor: askedMinor, transactions } = event.paid_so_far;
    const here = transactions.filter((transaction) => free.has(transaction.id));
    if (here.length === 0) continue;
    // What was paid before the range, or is another payment's, is not for these to pay.
    const elsewhere = transactions
      .filter((transaction) => !here.includes(transaction))
      .reduce((total, transaction) => total + transaction.amount_minor, 0);
    paidOutflow(event, here.map((transaction) => transaction.id), {
      title: forecast.events.includes(event) ? `${title} · part paid` : title,
      dueOn,
      askedMinor: Math.max(0, askedMinor - elsewhere),
    });
  }

  for (const event of forecast.events) {
    if (event.amount_minor >= 0) continue;
    if (event.paid_by !== undefined) {
      if (free.has(event.paid_by)) paidOutflow(event, [event.paid_by]);
      continue;
    }

    // An overdue payment goes on the day it was due, when the range goes back that far.
    const date = event.due_on !== undefined && event.due_on >= dateKey(from) ? event.due_on : event.date;
    if (!isInRange(date)) continue;
    const isGuess = event.kind === "detected";
    const matchDays = isGuess ? inferredEventToleranceDays(event.cadence_label ?? "") : samePaymentDays;
    const lastDay = isGuess ? dateKey(addDays(fromDateKey(date), matchDays)) : date;
    expectedOutflows.push({
      date,
      title: event.title,
      kind: event.kind,
      referenceId: String(event.reference_id),
      forecastMinor: Math.abs(event.amount_minor),
      accountId: event.account_id,
      accountName: event.account_name ?? null,
      toAccountName: event.to_account_name,
      linkedTransactionIds: [],
      settled: false,
      entered: event.transaction_id !== undefined,
      patternKey: event.pattern_key,
      matchDays,
      // An overdue one is still in the forecast, so it is still waited for.
      waitUntil: event.due_on === undefined ? lastDay : dateKey(today),
    });
  }

  const markedPaid = (
    referenceId: string,
    title: string,
    kind: string,
    obligation: { dueDate: Date; amountMinor: bigint; transactionId: number | null },
    payment: {
      accountId: number | null;
      account: { name: string } | null;
      transferToAccountId: number | null;
      transferToAccount: { name: string } | null;
    },
  ) => {
    const linkedTransactionIds = [obligation.transactionId].filter(isLinked);
    const date = dayFor(dateKey(obligation.dueDate), linkedTransactionIds);
    expectedOutflows.push({
      date,
      title,
      kind: payment.transferToAccountId !== null ? "transfer" : kind,
      referenceId,
      forecastMinor: Math.abs(Number(obligation.amountMinor)),
      accountId: payment.accountId,
      accountName: payment.account?.name ?? null,
      toAccountName: payment.transferToAccount?.name ?? null,
      linkedTransactionIds,
      settled: true,
      entered: false,
      // Ticked off by hand, so look further for it than for one nobody has vouched for.
      matchDays: 14,
      waitUntil: date,
    });
  };
  for (const occurrence of settledOccurrences) {
    const payment = occurrence.recurringPayment;
    markedPaid(`occurrence:${occurrence.id}`, payment.name, "recurring", occurrence, payment);
  }
  for (const commitment of settledCommitments) {
    markedPaid(`commitment:${commitment.id}`, commitment.description, "commitment", commitment, commitment);
  }

  expectedOutflows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const actuals = new Map(actualRows.map((row) => [row.id, row]));
  const matches = new Map<ExpectedOutflow, typeof actualRows>();

  // An obligation that names its transaction is matched outright: no guessing by
  // date and amount, and the transaction can never be taken for another.
  for (const expected of expectedOutflows) {
    const linked = expected.linkedTransactionIds.flatMap((id) => actuals.get(id) ?? []);
    if (linked.length === 0) continue;
    matches.set(expected, linked);
    for (const row of linked) actuals.delete(row.id);
  }

  // The best fits are settled first, and each transaction stands for one payment only.
  const fits = expectedOutflows
    .filter((expected) => !matches.has(expected) && !expected.entered)
    .flatMap((expected) =>
      [...actuals.values()].flatMap((transaction) => {
        const score = expectedPaymentScore(expected, transaction);
        return score === null ? [] : { expected, transaction, score };
      }),
    )
    .sort((a, b) => a.score - b.score);
  for (const { expected, transaction } of fits) {
    if (matches.has(expected) || !actuals.delete(transaction.id)) continue;
    matches.set(expected, [transaction]);
  }

  const items: ReconciliationItem[] = expectedOutflows.map((expected) => {
    const { forecastMinor } = expected;
    const paid = matches.get(expected) ?? [];
    const actualMinor = paid.length > 0
      ? paid.reduce((total, row) => total + Math.abs(Number(row.amountMinor)), 0)
      : null;
    const varianceMinor = actualMinor !== null ? actualMinor - forecastMinor : null;
    const notSeen = expected.waitUntil >= dateKey(today) ? "pending" : "missed";

    return {
      date: expected.date,
      label: expected.title,
      kind: expected.kind,
      reference_id: expected.referenceId,
      forecast_minor: forecastMinor,
      actual_minor: actualMinor,
      variance_minor: varianceMinor,
      status: actualMinor !== null ? "matched" : expected.settled ? "settled" : notSeen,
      outlier: varianceMinor !== null
        && Math.abs(varianceMinor) > Math.max(5000, Math.round(forecastMinor * 0.25)),
      account_name: expected.accountName,
      actual_description: paid.length > 1 ? `${paid.length} payments` : paid[0]?.description ?? null,
    };
  });

  const everydaySpending: number[] = [];
  for (const transaction of actuals.values()) {
    const actualMinor = Math.abs(Number(transaction.amountMinor));
    // Settling a card or a bond is money moving between your own accounts, and the
    // forecast drops the event once there is nothing left to pay. It is listed as paid,
    // with nothing to compare it with. Other money moved between accounts is not spent.
    if (transaction.category === null || !transferCategorySlugs.has(transaction.category.slug)) {
      if (transaction.type !== "transfer") everydaySpending.push(actualMinor);
      continue;
    }

    items.push({
      date: dateKey(transaction.occurredOn),
      label: transaction.description,
      kind: transaction.type,
      reference_id: `transaction:${transaction.id}`,
      forecast_minor: null,
      actual_minor: actualMinor,
      variance_minor: null,
      status: "settled",
      outlier: false,
      account_name: transaction.account?.name ?? null,
      actual_description: transaction.description,
    });
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));

  const matched = items.filter((item) => item.status === "matched");
  const missed = items.filter((item) => item.status === "missed");
  // Paying a card more than it asked for is not spending more than expected.
  const positiveVariances = matched
    .filter((item) => item.kind !== "credit_card")
    .map((item) => item.variance_minor ?? 0)
    .filter((variance) => variance > 0);

  const sum = (amounts: Array<number | null>) => amounts.reduce<number>((total, amount) => total + (amount ?? 0), 0);
  const forecastTotal = sum([...matched, ...missed].map((item) => item.forecast_minor));
  const actualTotal = sum(matched.map((item) => item.actual_minor));

  return {
    from: dateKey(from),
    to: dateKey(to),
    currency: forecast.currency,
    summary: {
      forecast_events: expectedOutflows.length,
      matched_events: matched.length,
      pending_events: items.filter((item) => item.status === "pending").length,
      missed_events: missed.length,
      settled_events: items.filter((item) => item.status === "settled").length,
      outliers: items.filter((item) => item.outlier).length,
      forecast_outflow_minor: forecastTotal,
      actual_outflow_minor: actualTotal,
      variance_minor: actualTotal - forecastTotal,
      variable_spend_buffer_minor: medianMinor(positiveVariances),
      everyday_spend_minor: sum(everydaySpending),
      everyday_spend_count: everydaySpending.length,
    },
    items,
  };
}
