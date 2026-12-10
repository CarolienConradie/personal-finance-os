import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { SESSION_COOKIE, SESSION_DURATION_SECONDS } from "@/lib/auth-constants";
import { prisma } from "@/lib/db";
import { findSessionUser, hashSessionToken as hashToken, type SessionUser } from "@/lib/session-store";

export type { SessionUser };

export async function createSession(userId: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DURATION_SECONDS * 1000);

  await prisma.session.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } },
  });
  await prisma.session.create({
    data: { id: hashToken(token), userId, expiresAt },
  });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;

  if (token) {
    await prisma.session.deleteMany({ where: { id: hashToken(token) } });
  }

  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return findSessionUser(jar.get(SESSION_COOKIE)?.value);
}
