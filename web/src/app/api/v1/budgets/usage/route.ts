import { connection, NextResponse, type NextRequest } from "next/server";
import { getBudgetUsage } from "@/lib/finance/budgets";
import { parseDateParam } from "@/lib/finance/shared";

export async function GET(request: NextRequest) {
  await connection();

  const asOf = parseDateParam(request.nextUrl.searchParams.get("as_of"));
  const monthsParam = request.nextUrl.searchParams.get("months");
  const requestedMonths = monthsParam === null ? Number.NaN : Number(monthsParam);
  const months = Number.isInteger(requestedMonths)
    ? Math.max(1, Math.min(12, requestedMonths))
    : 6;

  return NextResponse.json({ data: await getBudgetUsage(asOf, months) });
}
