import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

/** Failed sign-ins allowed from one address for one email before it has to wait. */
export const MAX_FAILURES = 10;
export const WINDOW_MS = 15 * 60 * 1000;
/** Rows whose window ended longer ago than this are cleared out. */
const KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Who is trying to sign in, as a hash of their address and the email they typed.
 * On Vercel, x-forwarded-for is set by the platform, not the client.
 */
export function attemptKey(email: string, forwardedFor: string | null): string {
  const client = forwardedFor?.split(",")[0]?.trim() || "local";
  return createHash("sha256").update(`${client}\n${email}`).digest("hex");
}

/**
 * Failed attempts are kept in Postgres rather than in memory: on Vercel every
 * instance had its own count, and a cold start emptied it, so the limit was
 * easy to get round by waiting for a new instance.
 */
export async function isLoginLocked(key: string, now = new Date()): Promise<boolean> {
  const attempt = await prisma.loginAttempt.findUnique({ where: { key } });
  return attempt !== null && attempt.resetAt > now && attempt.failures >= MAX_FAILURES;
}

export async function recordLoginFailure(key: string, now = new Date()): Promise<void> {
  // Counts up within an open window; the increment runs in the database, so two
  // failures at once both count.
  const counted = await prisma.loginAttempt.updateMany({
    where: { key, resetAt: { gt: now } },
    data: { failures: { increment: 1 } },
  });

  if (counted.count === 0) {
    const resetAt = new Date(now.getTime() + WINDOW_MS);
    await prisma.loginAttempt.upsert({
      where: { key },
      create: { key, failures: 1, resetAt },
      update: { failures: 1, resetAt },
    });
  }

  await prisma.loginAttempt.deleteMany({
    where: { resetAt: { lt: new Date(now.getTime() - KEEP_MS) } },
  });
}

export async function clearLoginFailures(key: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key } });
}
