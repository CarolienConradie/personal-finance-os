import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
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

const sql = await connect(connectionString);
const emailArg = process.argv.slice(2).find((arg) => arg.includes("@"));
const rl = readline.createInterface({ input, output });
const email = (emailArg ?? (await rl.question("Email: "))).trim().toLowerCase();
rl.close();

const password = process.env.FINANCE_PASSWORD ?? "";
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("Enter a valid email address");
}
if (password.length < 8) {
  throw new Error("Set FINANCE_PASSWORD to at least 8 characters");
}

const name = (process.env.FINANCE_USER_NAME ?? email.split("@")[0]).trim();
const now = new Date().toISOString();

const [user] = await sql`
  INSERT INTO "users" ("name", "email", "password", "created_at", "updated_at")
  VALUES (${name}, ${email}, ${hashPassword(password)}, ${now}, ${now})
  ON CONFLICT ("email") DO UPDATE SET
    "name" = excluded."name",
    "password" = excluded."password",
    "updated_at" = excluded."updated_at"
  RETURNING "id", "name", "email"
`;

console.log(`User ready: ${user.email} (${user.name})`);

await sql.end();
