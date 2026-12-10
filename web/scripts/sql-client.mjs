import { neon } from "@neondatabase/serverless";
import pg from "pg";

function isLocalPostgres(value) {
  try {
    const host = new URL(value).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

/**
 * A tagged-template SQL client for the scripts. Neon's HTTP driver cannot reach a
 * database on this machine, so a local URL gets node-postgres instead, the same
 * split the app makes for Prisma (src/lib/db.ts). Both answer `sql\`...\``,
 * `sql.query(text, params)` and `sql.end()`.
 */
export async function connect(connectionString) {
  if (!isLocalPostgres(connectionString)) {
    const sql = neon(connectionString);
    return Object.assign(sql, { end: async () => {} });
  }

  const client = new pg.Client({ connectionString });
  await client.connect();

  const sql = async (strings, ...values) => {
    const text = strings.reduce(
      (built, part, index) => built + part + (index < values.length ? `$${index + 1}` : ""),
      "",
    );
    return (await client.query(text, values)).rows;
  };
  sql.query = async (text, params = []) => (await client.query(text, params)).rows;
  sql.end = () => client.end();
  return sql;
}
