import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

const { monthsToShift, seedStatements } = await import("@/lib/demo-refresh");

describe("monthsToShift", () => {
  it("leaves the data alone in the month it was written for", () => {
    expect(monthsToShift(new Date("2026-11-19T08:00:00Z"))).toBe(0);
  });

  it("counts whole months forward, across a year end", () => {
    expect(monthsToShift(new Date("2026-12-10T08:00:00Z"))).toBe(1);
    expect(monthsToShift(new Date("2027-03-01T08:00:00Z"))).toBe(4);
  });

  it("goes by the South African calendar day", () => {
    // 22:30 UTC on 30 November is already 1 December in Johannesburg.
    expect(monthsToShift(new Date("2026-11-30T22:30:00Z"))).toBe(1);
  });
});

describe("seedStatements", () => {
  it("splits the demo data into whole statements", () => {
    const sql = readFileSync(path.resolve(import.meta.dirname, "../../prisma/seed/demo-data.sql"), "utf8");
    const statements = seedStatements(sql);

    expect(statements.length).toBeGreaterThan(50);
    for (const statement of statements) {
      expect(statement.endsWith(";")).toBe(true);
      expect(statement).toMatch(/^(INSERT|SELECT|UPDATE)\b/);
    }
  });
});
