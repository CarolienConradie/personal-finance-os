import { prisma } from "@/lib/db";
import { normaliseMerchant } from "@/lib/finance/shared";

interface MerchantTransaction {
  description: string;
  originalDescription: string | null;
}

interface RuleCategory {
  id: number;
}

export function merchantPatternFor(transaction: MerchantTransaction): string {
  return normaliseMerchant(transaction.originalDescription || transaction.description);
}

export async function createMerchantRule(
  pattern: string,
  category: RuleCategory,
  accountId: number | null,
  applyExisting: boolean,
): Promise<{ rule: { id: number; pattern: string; categoryId: number }; updated: number }> {
  const normalised = normaliseMerchant(pattern);
  const scopedAccountId = accountId ?? null;

  const existing = await prisma.categorizationRule.findFirst({
    where: {
      pattern: normalised,
      matchType: "normalized_contains",
      accountId: scopedAccountId,
    },
  });

  const attributes = {
    name: `Merchant: ${normalised}`,
    categoryId: category.id,
    priority: 100,
    isActive: true,
  };

  const rule = existing
    ? await prisma.categorizationRule.update({
        where: { id: existing.id },
        data: attributes,
      })
    : await prisma.categorizationRule.create({
        data: {
          ...attributes,
          pattern: normalised,
          matchType: "normalized_contains",
          accountId: scopedAccountId,
        },
      });

  let updated = 0;

  if (applyExisting) {
    const transactions = await prisma.transaction.findMany({
      where: { type: "expense", deletedAt: null },
      select: {
        id: true,
        accountId: true,
        description: true,
        originalDescription: true,
      },
    });

    for (const transaction of transactions) {
      const description = merchantPatternFor(transaction);

      if (!description.includes(normalised)) continue;
      if (scopedAccountId !== null && transaction.accountId !== scopedAccountId) continue;

      await prisma.transaction.update({
        where: { id: transaction.id },
        data: { categoryId: category.id },
      });
      updated += 1;
    }
  }

  await prisma.dismissedMerchant.deleteMany({ where: { pattern: normalised } });

  return { rule, updated };
}

export async function dismissMerchant(pattern: string) {
  const normalised = normaliseMerchant(pattern);

  return prisma.dismissedMerchant.upsert({
    where: { pattern: normalised },
    update: { createdAt: new Date() },
    create: { pattern: normalised, createdAt: new Date() },
  });
}

export async function restoreMerchant(pattern: string): Promise<void> {
  await prisma.dismissedMerchant.deleteMany({
    where: { pattern: normaliseMerchant(pattern) },
  });
}
