import { expect, test, type Page } from "@playwright/test";
import { OWNER } from "./owner";

async function submitSignIn(page: Page, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in and waits for the dashboard, so the session cookie is set before moving on. */
async function signIn(page: Page) {
  await submitSignIn(page, OWNER.password);
  await expect(page).toHaveURL(/:\d+\/$/);
}

test("sends a signed-out visitor to sign in", async ({ page }) => {
  await page.goto("/budget");
  await expect(page).toHaveURL(/\/login/);
});

test("refuses a wrong password, and offers no demo on the owner's app", async ({ page }) => {
  await submitSignIn(page, "not-the-password");
  await expect(page.getByText("Invalid email or password.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter hosted demo" })).toHaveCount(0);
});

test("signs in to the dashboard and opens the other screens", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Safe to spend" })).toBeVisible();
  await expect(page.getByText("Spendable now")).toBeVisible();
  await expect(page.getByText(/^R.+ (extra|short)$/)).toBeVisible();
  await expect(page.getByText("Net worth").first()).toBeVisible();

  for (const path of ["/budget", "/cash-flow", "/transactions", "/accounts", "/income"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  }
});

test("imports a statement once it has been reviewed", async ({ page }) => {
  const today = new Date().toISOString().slice(0, 10);
  await signIn(page);
  await page.goto("/imports");

  await page.locator('input[type="file"]').setInputFiles({
    name: "statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Date,Description,Amount\n${today},E2E CORNER BAKERY,-42.50\n`),
  });
  const committed = page.waitForResponse(
    (response) => /\/api\/v1\/imports\/\d+\/commit$/.test(response.url()) && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Import 1 row" }).click();
  expect((await committed).status()).toBe(200);

  await page.goto("/transactions");
  await expect(page.getByText("E2E CORNER BAKERY").first()).toBeVisible();
});

test("reloads the budget chart as soon as the plan is saved", async ({ page }) => {
  await signIn(page);
  await page.goto("/budget");
  // Comes from the chart's data, so the first load is done once it shows.
  await expect(page.getByText("Last month in total")).toBeVisible();

  await page.getByRole("button", { name: "Edit plan" }).click();
  await page.getByLabel("Housing budget").fill("1000");
  const reloaded = page.waitForResponse((response) => response.url().includes("/api/v1/budgets/usage"), {
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Save budget" }).click();

  const { data } = (await (await reloaded).json()) as { data: { planned_minor: number }[] };
  const planned = await page.evaluate(async () => (await (await fetch("/api/v1/budgets/current")).json()).data.planned_minor);
  expect(data.at(-1)?.planned_minor).toBe(planned);
});

test("shows the interest each savings account received this tax year", async ({ page }) => {
  await signIn(page);
  await page.goto("/savings");
  await expect(page.getByText(/interest received this tax year/)).toBeVisible();

  const { data } = await page.evaluate(async () => (await fetch("/api/v1/savings")).json());
  await expect(page.getByText("Interest this tax year")).toHaveCount(data.accounts.length);
});

test("breaks a payslip's deductions down when it is reviewed", async ({ page }) => {
  await signIn(page);
  await page.goto("/income");
  await page.getByRole("button", { name: "Review" }).first().click();

  const breakdown = page.getByText("Where your deductions went").locator("..");
  await expect(breakdown.getByRole("listitem")).toHaveText([/^PAYE/, /^UIF/, /^Other deductions/]);
});
