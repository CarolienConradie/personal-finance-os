import { afterAll, beforeEach, vi } from "vitest";

// Route handlers call connection() to tell Next.js not to prerender them. Outside a
// request it throws, and it has nothing to do in a test, so it resolves at once.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
import { prisma } from "@/lib/db";
import { testDatabaseUrl } from "./test-database";

if (process.env.DATABASE_URL !== testDatabaseUrl()) {
  throw new Error("The db tests must run with DATABASE_URL set to TEST_DATABASE_URL.");
}

/** Every table but the migration history, emptied before each test. */
beforeEach(async () => {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length > 0) {
    const list = tables.map(({ tablename }) => `"${tablename.replaceAll('"', '""')}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
