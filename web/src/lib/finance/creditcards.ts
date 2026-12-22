import { prisma } from "@/lib/db";
import type { CreditCardData } from "@/lib/finance/api";
import { mapAccount } from "@/lib/finance/accounts";
import { accountBalances } from "@/lib/finance/balances";
import { inCreditMinor, owedMinor } from "@/lib/finance/net-worth";
import { toMoney } from "@/lib/finance/shared";
import { mapTransaction } from "@/lib/finance/transactions";

export async function getCreditCards(): Promise<CreditCardData[]> {
  const cards = await prisma.account.findMany({
    where: { type: "credit_card", isActive: true, deletedAt: null },
    include: { savingsDetails: true, creditCardDetails: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const balances = await accountBalances(cards);

  const data: CreditCardData[] = [];

  for (const card of cards) {
    const balance = balances.get(card.id) ?? 0n;
    const detail = card.creditCardDetails[0];
    const outstanding = owedMinor(balance);
    const limit = detail?.creditLimitMinor ?? 0n;
    const available = limit > outstanding ? limit - outstanding : 0n;

    const transactions = await prisma.transaction.findMany({
      where: { deletedAt: null, accountId: card.id },
      include: { category: true },
      orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
      take: 10,
    });

    const account = mapAccount(card, balance);
    data.push({
      account,
      outstanding_minor: toMoney(outstanding),
      available_credit_minor: toMoney(available),
      utilisation_percent: limit > 0n
        ? Math.round((Number(outstanding) / Number(limit)) * 1000) / 10
        : null,
      credit_balance_minor: toMoney(inCreditMinor(balance)),
      next_payment_due_date: account.credit_card_detail?.next_payment_due_date ?? null,
      recent_transactions: transactions.map((transaction) => mapTransaction(transaction)),
    });
  }

  return data;
}
