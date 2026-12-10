import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  attemptKey,
  clearLoginFailures,
  isLoginLocked,
  MAX_FAILURES,
  recordLoginFailure,
  WINDOW_MS,
} from "@/lib/login-attempts";

const key = attemptKey("someone@example.test", "203.0.113.9");

async function fail(times: number, now = new Date()) {
  for (let i = 0; i < times; i++) await recordLoginFailure(key, now);
}

describe("failed sign-ins", () => {
  it("locks after the tenth failure, for every server instance", async () => {
    await fail(MAX_FAILURES - 1);
    expect(await isLoginLocked(key)).toBe(false);

    await fail(1);
    expect(await isLoginLocked(key)).toBe(true);
  });

  it("counts failures that arrive at the same moment", async () => {
    await fail(1);
    await Promise.all(Array.from({ length: 8 }, () => recordLoginFailure(key)));
    const attempt = await prisma.loginAttempt.findUniqueOrThrow({ where: { key } });
    expect(attempt.failures).toBe(9);
  });

  it("opens again once the window has passed, and starts a fresh count", async () => {
    const start = new Date();
    await fail(MAX_FAILURES, start);
    const later = new Date(start.getTime() + WINDOW_MS + 1000);

    expect(await isLoginLocked(key, later)).toBe(false);
    await recordLoginFailure(key, later);
    expect((await prisma.loginAttempt.findUniqueOrThrow({ where: { key } })).failures).toBe(1);
  });

  it("clears the count after a successful sign-in", async () => {
    await fail(3);
    await clearLoginFailures(key);
    expect(await prisma.loginAttempt.count()).toBe(0);
  });

  it("stores neither the address nor the email", async () => {
    await fail(1);
    const [row] = await prisma.loginAttempt.findMany();
    expect(row!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(attemptKey("someone@example.test", "203.0.113.9, 10.0.0.1")).toBe(key);
  });
});
