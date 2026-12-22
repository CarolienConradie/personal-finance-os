import { connection, NextResponse } from "next/server";
import { addDays, startOfDay } from "@/lib/dates";
import { buildReconciliation } from "@/lib/finance/cashflow";

/** How far back the forecast is compared with what was paid. */
const daysCompared = 30;

export async function GET() {
  await connection();

  const today = startOfDay(new Date());

  return NextResponse.json({ data: await buildReconciliation(addDays(today, -daysCompared), today) });
}
