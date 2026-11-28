import { connection, NextResponse } from "next/server";
import { getLegacySavings } from "@/lib/legacy-dashboard";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacySavings() });
}
