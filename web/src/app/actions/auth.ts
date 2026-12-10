"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { isDemoDeployment } from "@/lib/deployment-mode";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession, destroySession } from "@/lib/session";

export type LoginState = { error?: string };

const dummyHash = hashPassword("not-a-real-password");
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

function attemptKey(email: string, requestHeaders: Headers): string {
  const forwarded = requestHeaders.get("x-forwarded-for") ?? "local";
  return `${forwarded}:${email}`;
}

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const attempt = failedAttempts.get(key);
  if (!attempt || attempt.resetAt <= now) {
    return false;
  }
  return attempt.count >= 10;
}

function recordFailure(key: string): void {
  const now = Date.now();
  const attempt = failedAttempts.get(key);
  if (!attempt || attempt.resetAt <= now) {
    failedAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  attempt.count += 1;
}

export async function loginAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length === 0) {
    return { error: "Enter a valid email and password." };
  }

  const key = attemptKey(email, await headers());
  if (isRateLimited(key)) {
    return { error: "Too many attempts. Try again later." };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = verifyPassword(password, user?.password ?? dummyHash);

  if (!user || !valid) {
    recordFailure(key);
    return { error: "Invalid email or password." };
  }

  failedAttempts.delete(key);
  await createSession(user.id);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}

export async function demoLoginAction(): Promise<void> {
  if (!isDemoDeployment()) {
    redirect("/login");
  }

  const email = process.env.FINANCE_DEMO_EMAIL?.trim().toLowerCase();
  if (!email) {
    redirect("/login");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    redirect("/login");
  }

  // Everyone shares the demo account, so this must not end anyone else's session.
  await createSession(user.id);
  redirect("/");
}
