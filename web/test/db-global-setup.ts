import { execFileSync } from "node:child_process";
import path from "node:path";
import { testDatabaseUrl } from "./test-database";

/** Brings the test database up to the latest migration once, before any db test runs. */
export default function setup(): void {
  const url = testDatabaseUrl();
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url },
    stdio: "pipe",
  });
}
