import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { connect } from "./sql-client.mjs";

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

const connectionString =
  process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DATABASE_URL or DATABASE_URL_UNPOOLED");
}

const mode = process.env.FINANCE_DEPLOY_MODE === "demo" ? "demo" : "owner";
const prefix = mode === "demo" ? "FINANCE_DEMO" : "FINANCE_OWNER";
const email = process.env[`${prefix}_EMAIL`]?.trim().toLowerCase() ?? "";
const password = process.env[`${prefix}_PASSWORD`] ?? "";
const name = (process.env[`${prefix}_NAME`] ?? "").trim() || email.split("@")[0];

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error(`Set ${prefix}_EMAIL to a valid email address`);
}
if (password.length < 8) {
  throw new Error(`Set ${prefix}_PASSWORD to at least 8 characters`);
}

const sql = await connect(connectionString);
const [userCount] = await sql`SELECT COUNT(*)::int AS "count" FROM "users"`;
const [settingsCount] = await sql`SELECT COUNT(*)::int AS "count" FROM "settings"`;
if (userCount.count > 0 || settingsCount.count > 0) {
  throw new Error("Refusing to seed a database that already has users or settings");
}

/**
 * The demo data was written around December 2026, and its date literals are fixed. Seeded
 * unchanged in a later month it shows a dashboard whose newest transaction is months old,
 * which reads as an abandoned app rather than a working one.
 *
 * So every date literal moves by a whole number of months before the SQL runs. Whole
 * months, and every literal, so that nothing comes apart: a budget still covers the month
 * its transactions fall in, an income occurrence still lands on its pay date, and the
 * day of the month never changes. Days are clamped, so the 31st of a 30-day month becomes
 * the 30th rather than rolling into the next one.
 *
 * It does not try to make the current month look busy. On the 2nd of a month a finance
 * app has little to show, and that is honest.
 */
const SEED_REFERENCE_MONTH = "2026-12";

function monthsToShift(reference, today = new Date()) {
  const [year, month] = reference.split("-").map(Number);
  return (today.getFullYear() - year) * 12 + (today.getMonth() + 1 - month);
}

function shiftDateLiterals(sql, months) {
  if (months === 0) return sql;
  return sql.replace(/(\d{4})-(\d{2})-(\d{2})/g, (whole, y, m, d) => {
    const moved = new Date(Date.UTC(Number(y), Number(m) - 1 + months, 1));
    const lastDay = new Date(Date.UTC(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 0)).getUTCDate();
    const day = Math.min(Number(d), lastDay);
    return [
      moved.getUTCFullYear(),
      String(moved.getUTCMonth() + 1).padStart(2, "0"),
      String(day).padStart(2, "0"),
    ].join("-");
  });
}

const seedFile = path.resolve(process.cwd(), "prisma/seed/demo-data.sql");
const rawSeedSql = await readFile(seedFile, "utf8");
const shift = monthsToShift(SEED_REFERENCE_MONTH);
const seedSql = shiftDateLiterals(rawSeedSql, shift);
const statements = seedSql
  .split(/;\n/)
  .map((statement) => statement.trim())
  .filter(Boolean)
  .map((statement) => (statement.endsWith(";") ? statement : `${statement};`));

for (const statement of statements) {
  await sql.query(statement);
}

const now = new Date().toISOString();
await sql`
  INSERT INTO "users" ("name", "email", "password", "created_at", "updated_at")
  VALUES (${name}, ${email}, ${hashPassword(password)}, ${now}, ${now})
`;
await sql`UPDATE "settings" SET "demo_mode" = ${mode === "demo"}`;

console.log(`Seeded ${mode} workspace: ${email}`);
console.log(`Applied ${statements.length} seed statements`);
console.log(
  shift === 0
    ? `Demo dates left as written (reference month ${SEED_REFERENCE_MONTH})`
    : `Demo dates moved ${shift} month(s) forward from ${SEED_REFERENCE_MONTH}`,
);

await sql.end();
