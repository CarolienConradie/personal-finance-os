import { connection, NextResponse } from "next/server";
import { getCategories } from "@/lib/finance/categories";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getCategories() });
}
