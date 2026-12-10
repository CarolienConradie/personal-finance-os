import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

export type SessionUser = {
  id: number;
  name: string;
  email: string;
};

/** Sessions are stored by the hash of their token, so a database copy holds no usable cookies. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * The user a session token belongs to, or null when it matches no live session.
 *
 * Shared by the proxy and the server pages. It has no "server-only" import, so the
 * proxy can load it too.
 */
export async function findSessionUser(token: string | undefined): Promise<SessionUser | null> {
  if (!token) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { id: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt <= new Date()) {
    return null;
  }

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
  };
}
