import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { isDemoDeployment } from "@/lib/deployment-mode";
import { dateKey, startOfDay } from "@/lib/dates";

/**
 * Keeps the hosted demo current.
 *
 * The demo data in `prisma/seed/demo-data.sql` is written for November 2026. Left
 * alone, it ages: a month later the dashboard shows nothing spent and nothing earned.
 * Each night this reloads that data, moves every date forward by whole months so
 * November lands on the current month, and removes anything that hasn't happened yet.
 * Whole months keep the 25th on the 25th, so salary, rent and debit orders stay on
 * their usual days.
 */

/** The month the demo data was written for: November 2026. */
const DATA_YEAR = 2026;
const DATA_MONTH = 11;

/** Never emptied: who can sign in, and the migration history. */
const KEPT_TABLES = ["users", "app_sessions", "_prisma_migrations"];
/** Reloaded but never moved: tax years are real calendar dates. */
const UNMOVED_TABLES = ["tax_year_rules"];

const SEED_FILE = path.join(process.cwd(), "prisma/seed/demo-data.sql");
/** Far enough ahead that no row parked there can meet another. */
const PARKING_MONTHS = 1200;

export class DemoRefreshRefused extends Error {}

/** Whole months from the month the data was written for to the month `today` is in. */
export function monthsToShift(today: Date): number {
  const day = startOfDay(today);
  return (day.getUTCFullYear() - DATA_YEAR) * 12 + (day.getUTCMonth() + 1 - DATA_MONTH);
}

/** The seed file as single statements, the way `pnpm db:seed` reads it. */
export function seedStatements(sql: string): string[] {
  return sql
    .split(/;\n/)
    .map((statement) => statement.trim())
    .filter(Boolean)
    .map((statement) => (statement.endsWith(";") ? statement : `${statement};`));
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export async function refreshDemoData(now = new Date()) {
  // Two locks, so this can never empty a real workspace: the deployment must be the
  // demo, and the database itself must say it holds the demo.
  if (!isDemoDeployment()) {
    throw new DemoRefreshRefused("Only the demo deployment refreshes its data.");
  }
  const settings = await prisma.setting.findFirst({ select: { demoMode: true } });
  if (!settings?.demoMode) {
    throw new DemoRefreshRefused("This database is not marked as the demo. Seed it first.");
  }

  // Plain calendar dates, as the app keeps them (midnight UTC for a day in South Africa),
  // so the database's own time zone can't move anything by a day.
  const today = dateKey(now);
  const nowUtc = now.toISOString().slice(0, 19).replace("T", " ");
  const months = monthsToShift(now);
  const statements = seedStatements(await readFile(SEED_FILE, "utf8"));

  await prisma.$transaction(
    async (tx) => {
      // Postgres keeps these names in a type of its own, which the live demo's Neon driver
      // can't read, so both lists ask for them as text.
      const tables = await tx.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name::text AS table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      `;
      const emptied = tables
        .map((row) => row.table_name)
        .filter((name) => !KEPT_TABLES.includes(name));
      await tx.$executeRawUnsafe(
        `TRUNCATE ${emptied.map(quote).join(", ")} RESTART IDENTITY CASCADE`,
      );

      for (const statement of statements) {
        await tx.$executeRawUnsafe(statement);
      }

      // Move every date and timestamp forward by the same number of whole months.
      const columns = await tx.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT table_name::text AS table_name, column_name::text AS column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND data_type IN ('date', 'timestamp without time zone', 'timestamp with time zone')
      `;
      const byTable = new Map<string, string[]>();
      for (const { table_name: table, column_name: column } of columns) {
        if (KEPT_TABLES.includes(table) || UNMOVED_TABLES.includes(table)) continue;
        byTable.set(table, [...(byTable.get(table) ?? []), column]);
      }
      // In two steps: a century ahead, then back to the target month. Moving straight
      // there would put November's salary onto December's before December's has moved
      // on, and the one-pay-per-day rule rejects that.
      for (const [table, names] of byTable) {
        for (const step of [PARKING_MONTHS, months - PARKING_MONTHS]) {
          const sets = names
            .map((name) => `${quote(name)} = ${quote(name)} + make_interval(months => ${step})`)
            .join(", ");
          await tx.$executeRawUnsafe(`UPDATE ${quote(table)} SET ${sets}`);
        }
      }

      // Nothing from the future: money not yet spent or earned, payslips not yet paid,
      // statements not yet loaded, scores not yet checked.
      await tx.$executeRaw`DELETE FROM "transactions" WHERE "occurred_on" > ${today}::date`;
      await tx.$executeRaw`DELETE FROM "transfers" WHERE "occurred_on" > ${today}::date`;
      await tx.$executeRaw`DELETE FROM "payslips" WHERE "pay_date" > ${today}::date`;
      await tx.$executeRaw`DELETE FROM "import_batches" WHERE "imported_at" > ${nowUtc}::timestamp`;
      await tx.$executeRaw`DELETE FROM "credit_scores" WHERE "recorded_on" > ${today}::date`;
      await tx.$executeRaw`DELETE FROM "balance_snapshots" WHERE "snapshot_date" > ${today}::date`;

      // Plans that have already passed are history, not plans. The app rebuilds the
      // upcoming ones from each source's next date, so those must not be in the past.
      await tx.$executeRaw`
        DELETE FROM "income_occurrences"
        WHERE "status" = 'expected' AND "transaction_id" IS NULL AND "expected_date" < ${today}::date
      `;
      await tx.$executeRaw`
        DELETE FROM "recurring_occurrences"
        WHERE "status" = 'scheduled' AND "transaction_id" IS NULL AND "due_date" < ${today}::date
      `;
      await tx.$executeRaw`DELETE FROM "reminders" WHERE "status" = 'pending' AND "due_at" < ${today}::date`;
      for (let step = 0; step < 13; step += 1) {
        await tx.$executeRaw`
          UPDATE "income_sources" SET "next_expected_date" = "next_expected_date" + INTERVAL '1 month'
          WHERE "next_expected_date" < ${today}::date
        `;
        await tx.$executeRaw`
          UPDATE "recurring_payments"
          SET "next_due_date" = "next_due_date" + CASE "frequency"
            WHEN 'weekly' THEN INTERVAL '7 days'
            WHEN 'quarterly' THEN INTERVAL '3 months'
            WHEN 'annually' THEN INTERVAL '1 year'
            ELSE INTERVAL '1 month' END
          WHERE "next_due_date" < ${today}::date
        `;
        await tx.$executeRaw`
          UPDATE "credit_card_details"
          SET "next_payment_due_date" = "next_payment_due_date" + INTERVAL '1 month'
          WHERE "next_payment_due_date" < ${today}::date
        `;
        await tx.$executeRaw`
          UPDATE "credit_card_details"
          SET "next_statement_date" = "next_statement_date" + INTERVAL '1 month'
          WHERE "next_statement_date" < ${today}::date
        `;
      }

      // Text that names a date has to follow it.
      await tx.$executeRaw`
        UPDATE "budgets" SET "name" = 'Monthly plan — ' || to_char("period_start", 'FMMonth YYYY')
      `;
      await tx.$executeRaw`
        UPDATE "reminders"
        SET "title" = regexp_replace("title", '[0-9]{1,2} [A-Z][a-z]{2} [0-9]{4}', to_char("due_at", 'FMDD Mon YYYY'))
      `;
      await tx.$executeRaw`
        UPDATE "payslips"
        SET "original_filename" = 'payslip-' || to_char("period_start", 'YYYY-MM') || '.pdf',
            "stored_path" = 'demo/payslips/payslip-' || to_char("period_start", 'YYYY-MM') || '.pdf'
      `;
      await tx.$executeRaw`
        UPDATE "import_batches"
        SET "original_filename" = regexp_replace("original_filename", '[0-9]{4}-[0-9]{2}', to_char("statement_from", 'YYYY-MM')),
            "stored_path" = regexp_replace("stored_path", '[0-9]{4}-[0-9]{2}', to_char("statement_from", 'YYYY-MM'))
      `;

      await tx.$executeRaw`UPDATE "settings" SET "demo_mode" = TRUE`;
    },
    { timeout: 120_000, maxWait: 20_000 },
  );

  return { months, statements: statements.length, asOf: today };
}
