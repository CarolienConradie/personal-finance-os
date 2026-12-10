import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { testDatabaseUrl } from "../test/test-database";
import { OWNER } from "./owner";

/**
 * A fresh copy of the demo data before the browser tests: the latest migrations, every
 * table emptied, then the seed script the README uses, with a test owner account.
 */
export default async function globalSetup(): Promise<void> {
  const url = testDatabaseUrl();
  const cwd = path.resolve(__dirname, "..");
  const env = { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url };

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], { cwd, env, stdio: "pipe" });

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
  );
  const tables = rows.map(({ tablename }) => `"${tablename.replaceAll('"', '""')}"`).join(", ");
  await client.query(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
  await client.end();

  execFileSync("node", ["scripts/seed.mjs"], {
    cwd,
    env: {
      ...env,
      FINANCE_DEPLOY_MODE: "owner",
      FINANCE_OWNER_EMAIL: OWNER.email,
      FINANCE_OWNER_PASSWORD: OWNER.password,
    },
    stdio: "pipe",
  });
}
