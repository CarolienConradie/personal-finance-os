import { connection, NextResponse, type NextRequest } from "next/server";
import { getUncategorisedMerchants } from "@/lib/finance/categories";

export async function GET(request: NextRequest) {
  await connection();

  const searchParams = request.nextUrl.searchParams;
  const perPageParam = Number.parseInt(searchParams.get("per_page") ?? "", 10);
  const perPage = Number.isNaN(perPageParam)
    ? 25
    : Math.min(100, Math.max(10, perPageParam));
  const pageParam = Number.parseInt(searchParams.get("page") ?? "", 10);
  const page = Number.isNaN(pageParam) || pageParam < 1 ? 1 : pageParam;
  const statusParam = searchParams.get("status");
  const status = statusParam === "active" || statusParam === "dismissed" ? statusParam : null;

  const result = await getUncategorisedMerchants(perPage, page, status);

  return NextResponse.json({ data: result.data, meta: result.meta });
}
