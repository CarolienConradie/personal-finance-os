import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { isDemoDeployment } from "@/lib/deployment-mode";
import { safeNextPath } from "@/lib/safe-next-path";
import { createSession } from "@/lib/session";

/**
 * Opens the hosted demo without a login screen. The proxy sends anyone without a
 * session here, so a link to the demo lands straight on the page it points to.
 * Elsewhere it goes to the login page.
 */
export async function GET(request: NextRequest) {
  await connection();
  const login = NextResponse.redirect(new URL("/login", request.url));

  if (!isDemoDeployment()) return login;
  const email = process.env.FINANCE_DEMO_EMAIL?.trim().toLowerCase();
  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!user) return login;

  await createSession(user.id);
  const next = safeNextPath(request.nextUrl.searchParams.get("next"), request.nextUrl);
  return NextResponse.redirect(new URL(next, request.url));
}
