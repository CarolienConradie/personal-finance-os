import { timingSafeEqual } from "node:crypto";
import { connection, NextResponse, type NextRequest } from "next/server";
import { DemoRefreshRefused, refreshDemoData } from "@/lib/demo-refresh";
import { isDemoDeployment } from "@/lib/deployment-mode";

export const maxDuration = 120;

/** True when the request carries `Authorization: Bearer <CRON_SECRET>`. */
function fromScheduler(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Vercel's scheduler calls this every night (see vercel.json) to move the demo data
 * onto the current month. The owner deployment has the same schedule and answers 404.
 */
export async function GET(request: NextRequest) {
  await connection();

  if (!isDemoDeployment()) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (!fromScheduler(request)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }

  try {
    return NextResponse.json({ data: await refreshDemoData() });
  } catch (error) {
    if (error instanceof DemoRefreshRefused) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    throw error;
  }
}
