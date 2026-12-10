import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-constants";
import {
  DEMO_READ_ONLY_MESSAGE,
  isDemoDeployment,
  isMutatingMethod,
} from "@/lib/deployment-mode";
import { findSessionUser } from "@/lib/session-store";

/** Pages anyone may open without a session. */
const PUBLIC_PATHS = new Set(["/login", "/auth/expired"]);
/**
 * Routes that decide access themselves: the demo's own sign-in, and the nightly demo
 * refresh, which needs the scheduler's secret.
 */
const SELF_CHECKED_PATHS = new Set(["/demo", "/api/cron/refresh-demo"]);

function withDemoHeaders(response: NextResponse): NextResponse {
  if (isDemoDeployment()) {
    response.headers.set("x-robots-tag", "noindex, nofollow");
  }
  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const demo = isDemoDeployment();

  if (demo && pathname.startsWith("/api/v1") && isMutatingMethod(request.method)) {
    return withDemoHeaders(
      NextResponse.json({ error: DEMO_READ_ONLY_MESSAGE }, { status: 403 }),
    );
  }

  if (PUBLIC_PATHS.has(pathname) || SELF_CHECKED_PATHS.has(pathname)) {
    return withDemoHeaders(NextResponse.next());
  }

  // A cookie alone proves nothing, because anyone can set one. A request gets
  // through only if its token matches a live session in the database. This covers
  // the API, the pages and server actions, so a new route can't forget the check.
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const user = await findSessionUser(token);
  if (user) {
    return withDemoHeaders(NextResponse.next());
  }

  const isApi = pathname.startsWith("/api/");
  // On the demo, a visitor without a session is signed in to it and sent on to the
  // page they asked for, with no login screen on the way.
  const signIn = demo && request.method === "GET"
    ? new URL(`/demo?next=${encodeURIComponent(pathname + request.nextUrl.search)}`, request.url)
    : new URL("/login", request.url);
  const response = isApi
    ? NextResponse.json({ error: "Not signed in." }, { status: 401 })
    : NextResponse.redirect(signIn);
  if (token !== undefined) {
    response.cookies.delete(SESSION_COOKIE);
  }
  return withDemoHeaders(response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
