import { defineConfig, devices } from "@playwright/test";
import { testDatabaseUrl } from "./test/test-database";

// The browser tests run the production build against a throwaway local database,
// which they empty and re-seed: see e2e/global-setup.ts. Build with
// FINANCE_DEPLOY_MODE=owner, since the sign-in page is rendered at build time.
const databaseUrl = testDatabaseUrl();
const port = 3210;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    // localhost, not 127.0.0.1: the session cookie is marked secure in a production
    // build, and browsers accept that over plain http only on localhost.
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: databaseUrl,
      DATABASE_URL_UNPOOLED: databaseUrl,
      FINANCE_DEPLOY_MODE: "owner",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
