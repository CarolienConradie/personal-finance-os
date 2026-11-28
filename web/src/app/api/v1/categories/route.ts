import { connection, NextResponse } from "next/server";
import { getLegacyCategories } from "@/lib/legacy/categories";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacyCategories() });
}
