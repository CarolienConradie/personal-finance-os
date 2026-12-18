import { describe, expect, test } from "vitest";
import { dateKey, fromDateKey, nextPaydayDetails, previousBusinessDay } from "@/lib/dates";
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
  const rule = (from: Date) => nextPaydayDetails(from, 25);
  // The 25th falls on Christmas, so the rule pays on the 24th.
  const december = {
    date: fromDateKey("2026-12-24"),
    nominalDate: fromDateKey("2026-12-25"),
    adjusted: true,
    reason: "public_holiday",
  };
  const salary = (date: string) => ({ date, kind: "income", category_slug: "income.salary" });

  test("falls back to the rule when no income is expected", () => {
    expect(nextPayday([], today, rule)).toEqual(december);
  });

  test("keeps the rule, and its reason, when the pay is where the rule puts it", () => {
    expect(nextPayday([salary("2026-12-24")], today, rule)).toEqual(december);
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
    expect(nextPayday(events, today, rule)).toEqual(december);
  });
});

describe("nextPayday once the salary is in", () => {
  const paidFor = (date: string, category_slug = "income.salary") => ({ date, category_slug });

  test("moves on to January when December's pay lands early", () => {
    const payday = nextPayday([], fromDateKey("2026-12-18"), (from) => nextPaydayDetails(from, 25), [
      paidFor("2026-12-24"),
    ]);
    expect(dateKey(payday.date)).toBe("2027-01-25");
    expect(payday.adjusted).toBe(false);
  });

  test("moves on once the pay lands on payday itself", () => {
    const payday = nextPayday([], fromDateKey("2026-11-25"), (from) => nextPaydayDetails(from, 25), [
      paidFor("2026-11-25"),
    ]);
    expect(dateKey(payday.date)).toBe("2026-12-24");
  });

  test("still counts down to a pay that has not landed", () => {
    const payday = nextPayday([], fromDateKey("2026-12-18"), (from) => nextPaydayDetails(from, 25), [
      paidFor("2026-11-25"),
    ]);
    expect(dateKey(payday.date)).toBe("2026-12-24");
  });

  test("is not moved by other income paid early", () => {
    const payday = nextPayday([], fromDateKey("2026-12-18"), (from) => nextPaydayDetails(from, 25), [
      paidFor("2026-12-28", "income.freelance"),
    ]);
    expect(dateKey(payday.date)).toBe("2026-12-24");
  });
});
