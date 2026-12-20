import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { getDashboardData } from "@/lib/dashboard";
import { prisma } from "@/lib/db";
import { addDays, startOfDay } from "@/lib/dates";
import { getAccount, getAccounts } from "@/lib/finance/accounts";
import { buildForecast } from "@/lib/finance/cashflow";
import { getDashboardSummary, getGoals, getSavings } from "@/lib/finance/overview";

const today = startOfDay(new Date());
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);

type AccountFields = Partial<{
  type: string;
  openingBalanceMinor: bigint;
  openingDate: Date | null;
  isActive: boolean;
}>;

function createAccount(name: string, fields: AccountFields = {}) {
  return prisma.account.create({
    data: { name, type: "cheque", currency: "ZAR", openingBalanceMinor: 1_000_000n, ...fields },
  });
}

function addTransaction(accountId: number, amountMinor: number, occurredOn: Date, status = "posted") {
  return prisma.transaction.create({
    data: {
      accountId,
      occurredOn,
      description: "GROCER",
      amountMinor: BigInt(amountMinor),
      direction: amountMinor < 0 ? "debit" : "credit",
      type: "expense",
      status,
    },
  });
}

/** The same account's balance, as each screen that shows one reports it. */
async function balanceOnEachScreen(accountId: number) {
  await prisma.goal.create({
    data: { name: "Goal", targetMinor: 5_000_000n, currentMinor: 0n, monthlyContributionMinor: 0n, accountId },
  });
  const dashboard = await getDashboardSummary();
  const forecast = await buildForecast(today, addDays(today, 5));
  return {
    accounts: (await getAccounts({ activeOnly: true, type: null }))[0].balance_minor,
    account: (await getAccount(accountId))?.balance_minor,
    dashboard: dashboard.accounts[0].balance_minor,
    netWorth: dashboard.kpis.net_worth_minor,
    netWorthChart: dashboard.charts.net_worth.at(-1)?.net_worth_minor,
    forecast: forecast.starting_main_minor,
    goal: (await getGoals())[0].current_minor,
  };
}

const everywhere = (minor: number) => ({
  accounts: minor,
  account: minor,
  dashboard: minor,
  netWorth: minor,
  netWorthChart: minor,
  forecast: minor,
  goal: minor,
});

describe("an account's balance", () => {
  it("counts a pending charge on every screen", async () => {
    const account = await createAccount("Cheque");
    await addTransaction(account.id, -50_000, today, "pending");

    expect(await balanceOnEachScreen(account.id)).toEqual(everywhere(950_000));
  });

  it("leaves a future transaction until its day on every screen", async () => {
    const account = await createAccount("Cheque");
    await addTransaction(account.id, -50_000, addDays(today, 7));

    expect(await balanceOnEachScreen(account.id)).toEqual(everywhere(1_000_000));
  });

  it("counts a transaction from years ago on every screen", async () => {
    const account = await createAccount("Cheque", { openingDate: addDays(today, -900) });
    await addTransaction(account.id, -300_000, addDays(today, -800));

    expect(await balanceOnEachScreen(account.id)).toEqual(everywhere(700_000));
  });

  it("leaves a future transaction out of a savings balance", async () => {
    const account = await createAccount("Savings", { type: "savings" });
    await addTransaction(account.id, -20_000, today, "pending");
    await addTransaction(account.id, -50_000, addDays(today, 7));

    expect((await getSavings()).accounts[0].balance_minor).toBe(980_000);
  });
});

describe("a card with a pending charge", () => {
  async function createCard() {
    await createAccount("Cheque");
    const card = await createAccount("Card", { type: "credit_card", openingBalanceMinor: 0n });
    const due = addDays(today, 10);
    await prisma.creditCardDetail.create({
      data: {
        accountId: card.id,
        creditLimitMinor: 5_000_000n,
        paymentStrategy: "full_balance",
        nextPaymentDueDate: due,
        paymentDueDay: due.getUTCDate(),
      },
    });
    await addTransaction(card.id, -120_000, addDays(today, -1), "pending");
    return { card, due };
  }

  it("has its payment planned in the forecast", async () => {
    const { due } = await createCard();

    const { events } = await buildForecast(today, addDays(today, 15));

    expect(events.map((event) => [event.date, event.title, event.amount_minor])).toEqual([
      [due.toISOString().slice(0, 10), "Credit card payoff", -120_000],
    ]);
  });

  it("has the full amount in its payment reminder", async () => {
    const { card, due } = await createCard();
    await prisma.reminder.create({
      data: {
        title: "Card",
        dueAt: due,
        status: "pending",
        remindableType: "account",
        remindableId: card.id,
        metadata: { type: "credit_card_payment", account_id: card.id },
      },
    });
    const { GET } = await import("@/app/api/v1/reminders/route");

    const response = await GET(new NextRequest("http://localhost/api/v1/reminders"));
    const { data } = (await response.json()) as { data: Array<{ title: string; body: string }> };

    const reminder = data.find((item) => item.title.startsWith("Credit card payment") && item.title.endsWith(": Card"));
    expect(reminder?.body.replace(/\s/g, "")).toContain("R1200.00fullbalance");
  });
});

describe("net worth over the last year", () => {
  const asOf = day("2026-06-15");

  async function chart() {
    const data = await getDashboardData(asOf);
    const points = Object.fromEntries(data.charts.netWorth.map((point) => [point.month, Number(point.netWorthMinor)]));
    return { points, card: Number(data.kpis.netWorthMinor) };
  }

  it("ends on the figure the net worth card shows", async () => {
    const cheque = await createAccount("Cheque", { openingDate: day("2024-01-01") });
    await addTransaction(cheque.id, -300_000, day("2024-06-01"));
    await addTransaction(cheque.id, -50_000, day("2026-05-10"), "pending");
    await createAccount("Loan", { type: "loan", openingBalanceMinor: 20_000n });
    await createAccount("Opens later", { openingBalanceMinor: 5_000n, openingDate: day("2026-09-01") });

    const { points, card } = await chart();

    expect(card).toBe(675_000);
    expect(points["2026-06"]).toBe(card);
    expect(points["2025-07"]).toBe(720_000);
  });

  it("leaves out an account that is switched off, in every month", async () => {
    await createAccount("Cheque");
    await createAccount("Old account", { openingBalanceMinor: 400_000n, isActive: false });

    const { points, card } = await chart();

    expect(card).toBe(1_000_000);
    expect(new Set(Object.values(points))).toEqual(new Set([1_000_000]));
  });

  it("starts an account at its opening date or its first transaction, whichever is earlier", async () => {
    await createAccount("Opened in March", { openingBalanceMinor: 100n, openingDate: day("2026-03-10") });
    const earlier = await createAccount("Used before it opened", { openingBalanceMinor: 1_000n, openingDate: day("2026-04-01") });
    await addTransaction(earlier.id, 10, day("2026-02-20"));
    const undated = await createAccount("No opening date", { openingBalanceMinor: 10_000n });
    await addTransaction(undated.id, 1, day("2026-01-05"));
    await createAccount("Always there", { openingBalanceMinor: 100_000n });

    const { points } = await chart();

    expect(points).toMatchObject({
      "2025-12": 100_000,
      "2026-01": 110_001,
      "2026-02": 111_011,
      "2026-03": 111_111,
      "2026-06": 111_111,
    });
  });
});
