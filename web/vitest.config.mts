import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

const root = import.meta.dirname;
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "";

export default defineConfig({
  resolve: {
    alias: {
      // Mirrors the "@/*" path alias in tsconfig.json so tests can import app modules.
      "@": path.resolve(root, "src"),
      // Next.js build-time guard with no runtime behaviour.
      "server-only": path.resolve(root, "test/server-only-stub.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "src/**/*.db.test.ts"],
        },
      },
      {
        // Route and storage tests against a real Postgres: `pnpm test:db` with
        // TEST_DATABASE_URL pointing at a throwaway local database.
        extends: true,
        test: {
          name: "db",
          include: ["src/**/*.db.test.ts"],
          globalSetup: ["test/db-global-setup.ts"],
          setupFiles: ["test/db-setup.ts"],
          env: { DATABASE_URL: testDatabaseUrl, DATABASE_URL_UNPOOLED: testDatabaseUrl },
          // Every file resets the same database, so they take turns.
          fileParallelism: false,
        },
      },
    ],
  },
});
