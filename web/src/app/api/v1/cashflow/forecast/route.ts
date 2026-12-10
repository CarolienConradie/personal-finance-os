import { connection, NextResponse, type NextRequest } from "next/server";
import { buildForecast, resolveForecastRange } from "@/lib/finance/cashflow";

export async function GET(request: NextRequest) {
  await connection();

  const { from, to } = await resolveForecastRange(request.nextUrl.searchParams);

  return NextResponse.json({ data: await buildForecast(from, to) });
}
