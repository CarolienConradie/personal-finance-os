import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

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

const sql = neon(connectionString);
const [userCount] = await sql`SELECT COUNT(*)::int AS "count" FROM "users"`;
const [settingsCount] = await sql`SELECT COUNT(*)::int AS "count" FROM "settings"`;
if (userCount.count > 0 || settingsCount.count > 0) {
  throw new Error("Refusing to seed a database that already has users or settings");
}

const seedFile = path.resolve(process.cwd(), "prisma/seed/demo-data.sql");
const seedSql = await readFile(seedFile, "utf8");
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
