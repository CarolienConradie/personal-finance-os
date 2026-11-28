import "server-only";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

const dummyHash = hashPassword("not-a-real-password");

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, encoded] = stored.split("$");
  const candidateHash =
    scheme === "scrypt" && salt && encoded
      ? scryptSync(password, salt, 64)
      : scryptSync(password, "dummy-salt", 64);
  const expectedHash = Buffer.from(
    scheme === "scrypt" && salt && encoded
      ? encoded
      : dummyHash.split("$")[2],
    "hex",
  );

  if (candidateHash.length !== expectedHash.length) {
    return false;
  }

  return timingSafeEqual(candidateHash, expectedHash);
}
