import { connection, NextResponse, type NextRequest } from "next/server";
import { buildReconciliation, resolveForecastRange } from "@/lib/legacy/cashflow";

export async function GET(request: NextRequest) {
  await connection();

  const { from, to } = await resolveForecastRange(request.nextUrl.searchParams);

  return NextResponse.json({ data: await buildReconciliation(from, to) });
}
