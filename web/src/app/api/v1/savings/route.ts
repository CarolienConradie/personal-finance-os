import { connection, NextResponse } from "next/server";
import { getSavings } from "@/lib/finance/overview";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getSavings() });
}
