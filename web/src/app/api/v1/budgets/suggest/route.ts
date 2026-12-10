import { connection, NextResponse, type NextRequest } from "next/server";
import { getBudgetSuggestion } from "@/lib/finance/budgets";
import { parseDateParam } from "@/lib/finance/shared";

export async function GET(request: NextRequest) {
  await connection();

  const asOf = parseDateParam(request.nextUrl.searchParams.get("as_of"));

  return NextResponse.json({ data: await getBudgetSuggestion(asOf) });
}
