import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import type { IncomeSource, Occurrence } from "@/lib/finance/api";
import {
  booleanParam,
  incomeKindLabel,
  toDateString,
  toMoney,
  toMoneyOrNull,
} from "@/lib/finance/serializers";

export async function GET(request: NextRequest) {
  await connection();

  const activeOnly = booleanParam(request.nextUrl.searchParams, "active_only", true);

  const sources = await prisma.incomeSource.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    include: {
      account: true,
      category: true,
      occurrences: {
        orderBy: { expectedDate: "desc" },
        take: 8,
      },
    },
    orderBy: { name: "asc" },
  });

  const data: IncomeSource[] = sources.map((source) => ({
    id: source.id,
    name: source.name,
    kind: source.kind,
    kind_label: incomeKindLabel(source.kind),
    gross_amount_minor: toMoneyOrNull(source.grossAmountMinor),
    net_amount_minor: toMoney(source.netAmountMinor),
    currency: source.currency,
    frequency: source.frequency,
    expected_day: source.expectedDay,
    next_expected_date: toDateString(source.nextExpectedDate),
    start_date: toDateString(source.startDate),
    end_date: toDateString(source.endDate),
    is_active: source.isActive,
    notes: source.notes,
    account: source.account ? { id: source.account.id, name: source.account.name } : null,
    category: source.category
      ? { id: source.category.id, name: source.category.name }
      : null,
    occurrences: source.occurrences.map(
      (occurrence): Occurrence => ({
        id: occurrence.id,
        expected_date: toDateString(occurrence.expectedDate) ?? "",
        expected_amount_minor: toMoney(occurrence.expectedAmountMinor),
        actual_date: toDateString(occurrence.actualDate),
        actual_amount_minor: toMoneyOrNull(occurrence.actualAmountMinor),
        status: occurrence.status,
      }),
    ),
  }));

  const summary = {
    expected_monthly_minor: data
      .filter((source) => source.is_active && source.frequency === "monthly")
      .reduce((total, source) => total + source.net_amount_minor, 0),
  };

  return NextResponse.json({ data, summary });
}
