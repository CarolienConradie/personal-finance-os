import { describe, expect, test } from "vitest";
import { dateKey, fromDateKey, previousBusinessDay } from "@/lib/dates";
import { nextPayday } from "@/lib/finance/payday";

describe("payday lands on or before the nominal day", () => {
  const cases: Array<[string, string, string]> = [
    ["2026-11-25", "2026-11-25", "a Wednesday, paid on the day"],
    ["2026-12-25", "2026-12-24", "Christmas Day, paid the day before"],
    ["2027-04-25", "2027-04-23", "a Sunday, paid on the Friday"],
    ["2026-10-25", "2026-10-23", "a Sunday, paid on the Friday"],
  ];

  for (const [nominal, expected, why] of cases) {
    test(`${nominal} -> ${expected} (${why})`, () => {
      expect(dateKey(previousBusinessDay(fromDateKey(nominal)))).toBe(expected);
    });
  }

  test("never moves payday later", () => {
    for (let month = 0; month < 12; month += 1) {
      const nominal = fromDateKey(`2027-${String(month + 1).padStart(2, "0")}-25`);
      expect(previousBusinessDay(nominal).getTime()).toBeLessThanOrEqual(nominal.getTime());
    }
  });
});

describe("nextPayday follows the income actually expected", () => {
  const today = fromDateKey("2026-12-01");
  // The 25th falls on Christmas, so the rule pays on the 24th.
  const rule = {
    date: fromDateKey("2026-12-24"),
    nominalDate: fromDateKey("2026-12-25"),
    adjusted: true,
    reason: "public_holiday" as const,
  };
  const salary = (date: string) => ({ date, kind: "income", category_slug: "income.salary" });

  test("falls back to the rule when no income is expected", () => {
    expect(nextPayday([], today, rule)).toBe(rule);
  });

  test("keeps the rule, and its reason, when the pay is where the rule puts it", () => {
    expect(nextPayday([salary("2026-12-24")], today, rule)).toBe(rule);
  });

  test("follows a pay moved by hand", () => {
    const payday = nextPayday([salary("2026-12-18")], today, rule);
    expect(dateKey(payday.date)).toBe("2026-12-18");
    expect(payday.adjusted).toBe(false);
    expect(payday.reason).toBeNull();
  });

  test("prefers the salary over other income that lands first", () => {
    const side = { date: "2026-12-10", kind: "income", category_slug: "income.freelance" };
    expect(dateKey(nextPayday([side, salary("2026-12-18")], today, rule).date)).toBe("2026-12-18");
  });

  test("uses other income when no salary is expected", () => {
    const side = { date: "2026-12-10", kind: "income", category_slug: "income.freelance" };
    expect(dateKey(nextPayday([side], today, rule).date)).toBe("2026-12-10");
  });

  test("ignores income before today and money going out", () => {
    const events = [
      salary("2026-11-25"),
      { date: "2026-12-05", kind: "recurring", category_slug: "income.salary" },
    ];
    expect(nextPayday(events, today, rule)).toBe(rule);
  });
});
