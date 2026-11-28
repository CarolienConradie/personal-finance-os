import { connection, NextResponse } from "next/server";
import { getLegacyDashboardData } from "@/lib/legacy-dashboard";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacyDashboardData() });
}
