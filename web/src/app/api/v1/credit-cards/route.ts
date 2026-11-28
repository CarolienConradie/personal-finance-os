import { connection, NextResponse } from "next/server";
import { getLegacyCreditCards } from "@/lib/legacy/creditcards";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacyCreditCards() });
}
