import "server-only";
import { prisma } from "@/lib/db";
import { addDays, addMonthsNoOverflow, dateKey, endOfMonth, startOfDay, startOfMonth } from "@/lib/dates";
import { netWorthTotals } from "@/lib/finance/net-worth";
import { countedStatuses } from "@/lib/finance/shared";

interface BalanceAccount {
  id: number;
  openingBalanceMinor: bigint;
}

interface NetWorthAccount extends BalanceAccount {
  type: string;
  includeInNetWorth: boolean;
  openingDate: Date | null;
}

/** The transactions that can count towards these accounts' balances, whatever their date. */
export function countedTransactions(accounts: Array<{ id: number }>) {
  return {
    deletedAt: null,
    accountId: { in: accounts.map((account) => account.id) },
    status: { in: [...countedStatuses] },
  };
}

/** Balances at the end of each of `days`, which must be in order, oldest first. */
async function balancesOnDays(accounts: BalanceAccount[], days: Date[]): Promise<Array<Map<number, bigint>>> {
  const ends = days.map((date) => addDays(startOfDay(date), 1));
  const counted = countedTransactions(accounts);
  const [before, after] = await Promise.all([
    prisma.transaction.groupBy({
      by: ["accountId"],
      where: { ...counted, occurredOn: { lt: ends[0] } },
      _sum: { amountMinor: true },
    }),
    ends.length > 1
      ? prisma.transaction.findMany({
          where: { ...counted, occurredOn: { gte: ends[0], lt: ends[ends.length - 1] } },
          select: { accountId: true, occurredOn: true, amountMinor: true },
          orderBy: { occurredOn: "asc" },
        })
      : [],
  ]);

  const running = new Map(accounts.map((account) => [account.id, account.openingBalanceMinor]));
  const add = (accountId: number, amount: bigint) =>
    running.set(accountId, (running.get(accountId) ?? 0n) + amount);

  for (const row of before) add(row.accountId, row._sum.amountMinor ?? 0n);

  let next = 0;
  return ends.map((end) => {
    for (; next < after.length && after[next].occurredOn < end; next += 1) {
      add(after[next].accountId, after[next].amountMinor);
    }
    return new Map(running);
  });
}

/**
 * What is in each account at the end of a day, today unless told otherwise.
 *
 * This is the only place a balance is worked out. Eight screens and routes used to add
 * one up for themselves, and differed on pending charges and on transactions dated
 * ahead, so the forecast could start from more money than the dashboard showed.
 */
export async function accountBalances(
  accounts: BalanceAccount[],
  asOf: Date = new Date(),
): Promise<Map<number, bigint>> {
  if (accounts.length === 0) return new Map();
  return (await balancesOnDays(accounts, [asOf]))[0];
}

/**
 * Net worth at the end of each of the last `months` months, the last one being `asOf`.
 *
 * A past month leaves out an account that had not started yet: one starts on its
 * opening date or its first transaction, whichever is earlier. The last point counts
 * every account, so it is always the figure the net worth card shows.
 */
export async function netWorthHistory(accounts: NetWorthAccount[], asOf: Date, months: number) {
  const firstMonth = addMonthsNoOverflow(startOfMonth(asOf), -(months - 1));
  const monthStarts = Array.from({ length: months }, (_, index) => addMonthsNoOverflow(firstMonth, index));
  const days = monthStarts.map((month, index) => (index === months - 1 ? asOf : endOfMonth(month)));

  const [balances, firstTransactions] = await Promise.all([
    balancesOnDays(accounts, days),
    prisma.transaction.groupBy({
      by: ["accountId"],
      where: countedTransactions(accounts),
      _min: { occurredOn: true },
    }),
  ]);
  const firstTransactionOn = new Map(firstTransactions.map((row) => [row.accountId, row._min.occurredOn]));
  const hasStartedBy = (account: NetWorthAccount, day: Date) => {
    const starts = [account.openingDate, firstTransactionOn.get(account.id)].filter((date) => date instanceof Date);
    return starts.length === 0 || starts.some((date) => date <= day);
  };

  return days.map((day, index) => {
    const open = index === months - 1 ? accounts : accounts.filter((account) => hasStartedBy(account, day));
    const held = (type: string) =>
      open
        .filter((account) => account.includeInNetWorth && account.type === type)
        .reduce((total, account) => total + (balances[index].get(account.id) ?? 0n), 0n);

    return {
      month: dateKey(monthStarts[index]).slice(0, 7),
      label: new Intl.DateTimeFormat("en-ZA", { month: "short", timeZone: "UTC" }).format(monthStarts[index]),
      date: day,
      ...netWorthTotals(open, balances[index]),
      savingsMinor: held("savings"),
      investmentsMinor: held("investment"),
    };
  });
}
