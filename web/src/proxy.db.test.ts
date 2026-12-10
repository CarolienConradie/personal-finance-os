import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as listAccounts } from "@/app/api/v1/accounts/route";
import { prisma } from "@/lib/db";
import { hashSessionToken } from "@/lib/session-store";
import { proxy } from "@/proxy";

/** A signed-in user's cookie value, with its session stored as the app stores it. */
async function signedIn(expiresInMs = 60 * 60 * 1000) {
  const user = await prisma.user.create({
    data: { name: "Owner", email: "owner@example.test", password: "not-used-here" },
  });
  const token = randomBytes(32).toString("base64url");
  await prisma.session.create({
    data: { id: hashSessionToken(token), userId: user.id, expiresAt: new Date(Date.now() + expiresInMs) },
  });
  return token;
}

function request(path: string, cookie?: string, method = "GET") {
  const headers = new Headers();
  if (cookie !== undefined) headers.set("cookie", `finance_session=${cookie}`);
  return new NextRequest(new URL(path, "http://localhost"), { headers, method });
}

const passedThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("the API behind the proxy, with real sessions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lets a live session through to the route", async () => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "owner");
    const token = await signedIn();
    await prisma.account.create({ data: { name: "Everyday account", type: "bank" } });

    expect(passedThrough(await proxy(request("/api/v1/accounts", token)))).toBe(true);
    const response = await listAccounts(new NextRequest("http://localhost/api/v1/accounts"));
    const body = (await response.json()) as { data: Array<{ name: string }> };
    expect(body.data.map((account) => account.name)).toEqual(["Everyday account"]);
  });

  it("refuses a made-up cookie and an expired session", async () => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "owner");
    const expired = await signedIn(-1000);

    expect((await proxy(request("/api/v1/accounts", "made-up"))).status).toBe(401);
    expect((await proxy(request("/api/v1/accounts", expired))).status).toBe(401);
    expect((await proxy(request("/api/v1/accounts"))).status).toBe(401);
  });

  it("sends a page visitor without a live session to sign in", async () => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "owner");
    const response = await proxy(request("/budget", "made-up"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toMatch(/\/login/);
  });

  it("refuses every change on the demo, even from a signed-in visitor", async () => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "demo");
    const token = await signedIn();

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect((await proxy(request("/api/v1/accounts", token, method))).status).toBe(403);
    }
    expect(passedThrough(await proxy(request("/api/v1/accounts", token)))).toBe(true);
  });
});
