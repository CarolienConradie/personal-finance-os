import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID_TOKEN = "a-token-with-a-live-session";

vi.mock("@/lib/session-store", () => ({
  findSessionUser: vi.fn(async (token: string | undefined) =>
    token === VALID_TOKEN ? { id: 1, name: "Owner", email: "owner@example.test" } : null,
  ),
}));

const { proxy } = await import("./proxy");

function request(path: string, init: { cookie?: string; method?: string } = {}) {
  const headers = new Headers();
  if (init.cookie !== undefined) {
    headers.set("cookie", `finance_session=${init.cookie}`);
  }
  return new NextRequest(new URL(path, "http://localhost"), { headers, method: init.method ?? "GET" });
}

function passedThrough(response: Response) {
  return response.headers.get("x-middleware-next") === "1";
}

describe("proxy", () => {
  beforeEach(() => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "owner");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses an API call with a made-up session cookie", async () => {
    const response = await proxy(request("/api/v1/transactions", { cookie: "anything" }));

    expect(response.status).toBe(401);
    expect(passedThrough(response)).toBe(false);
    expect(response.headers.get("set-cookie")).toMatch(/finance_session=;/);
  });

  it("refuses a change with a made-up session cookie", async () => {
    const response = await proxy(request("/api/v1/accounts", { cookie: "anything", method: "POST" }));

    expect(response.status).toBe(401);
  });

  it("sends a page request with a made-up cookie to the login page", async () => {
    const response = await proxy(request("/settings", { cookie: "anything" }));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/login");
  });

  it("refuses an API call with no cookie", async () => {
    const response = await proxy(request("/api/v1/dashboard"));

    expect(response.status).toBe(401);
  });

  it("lets a request with a live session through", async () => {
    expect(passedThrough(await proxy(request("/api/v1/dashboard", { cookie: VALID_TOKEN })))).toBe(true);
    expect(passedThrough(await proxy(request("/", { cookie: VALID_TOKEN })))).toBe(true);
  });

  it("always lets the login page through", async () => {
    expect(passedThrough(await proxy(request("/login")))).toBe(true);
    expect(passedThrough(await proxy(request("/login", { cookie: "anything" })))).toBe(true);
  });

  it("keeps the demo read-only even with a live session", async () => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "demo");

    const response = await proxy(request("/api/v1/accounts", { cookie: VALID_TOKEN, method: "POST" }));

    expect(response.status).toBe(403);
  });
});

describe("proxy on the demo", () => {
  beforeEach(() => {
    vi.stubEnv("FINANCE_DEPLOY_MODE", "demo");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signs a visitor straight in to the page they asked for", async () => {
    const response = await proxy(request("/budget?month=2026-12"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/demo?next=%2Fbudget%3Fmonth%3D2026-12");
  });

  it("still answers an API call without a session with 401", async () => {
    expect((await proxy(request("/api/v1/dashboard"))).status).toBe(401);
  });

  it("lets the demo sign-in route through", async () => {
    expect(passedThrough(await proxy(request("/demo")))).toBe(true);
  });
});
