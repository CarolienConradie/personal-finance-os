import { connection, NextResponse } from "next/server";
import { getCreditCards } from "@/lib/finance/creditcards";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getCreditCards() });
}
