import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-constants";
import {
  DEMO_READ_ONLY_MESSAGE,
  isDemoDeployment,
  isMutatingMethod,
} from "@/lib/deployment-mode";

function withDemoHeaders(response: NextResponse): NextResponse {
  if (isDemoDeployment()) {
    response.headers.set("x-robots-tag", "noindex, nofollow");
  }
  return response;
}

export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has(SESSION_COOKIE);
  const pathname = request.nextUrl.pathname;
  const demo = isDemoDeployment();

  if (demo && pathname.startsWith("/api/v1") && isMutatingMethod(request.method)) {
    return withDemoHeaders(
      NextResponse.json({ error: DEMO_READ_ONLY_MESSAGE }, { status: 403 }),
    );
  }

  if (!hasSession && pathname !== "/login") {
    return withDemoHeaders(NextResponse.redirect(new URL("/login", request.url)));
  }

  return withDemoHeaders(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
