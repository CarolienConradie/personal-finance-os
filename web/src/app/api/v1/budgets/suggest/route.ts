import { connection, NextResponse, type NextRequest } from "next/server";
import { getLegacyBudgetSuggestion } from "@/lib/legacy/budgets";
import { parseDateParam } from "@/lib/legacy/shared";

export async function GET(request: NextRequest) {
  await connection();

  const asOf = parseDateParam(request.nextUrl.searchParams.get("as_of"));

  return NextResponse.json({ data: await getLegacyBudgetSuggestion(asOf) });
}
