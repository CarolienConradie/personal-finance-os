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
  const rule = (day: number) => (from: Date) => nextPaydayDetails(from, day);
  const salaryIncome = { kind: "salary", category: { slug: "income.salary" } };
  const paid = (date: string, incomeSource: { kind: string; category: { slug: string } | null } = salaryIncome) => ({
    expectedDate: fromDateKey(date),
    scheduledDate: null,
    incomeSource,
  });
  const on = (today: string, received: NonNullable<Parameters<typeof nextPayday>[3]>, events: Parameters<typeof nextPayday>[0] = [], day = 25) =>
    dateKey(nextPayday(events, fromDateKey(today), rule(day), received).date);

  test("moves on to January when December's pay lands early", () => {
    const payday = nextPayday([], fromDateKey("2026-12-18"), rule(25), [paid("2026-12-24")]);
    expect(dateKey(payday.date)).toBe("2027-01-25");
    expect(payday.adjusted).toBe(false);
  });

  test("moves on once the pay lands on payday itself", () => {
    expect(on("2026-11-25", [paid("2026-11-25")])).toBe("2026-12-24");
  });

  test("still counts down to a pay that has not landed", () => {
    expect(on("2026-12-18", [paid("2026-11-25")])).toBe("2026-12-24");
  });

  test("counts a salary saved from a payslip, which has no category", () => {
    expect(on("2026-12-18", [paid("2026-12-24", { kind: "salary", category: null })])).toBe("2027-01-25");
  });

  test("is not moved by other income paid early", () => {
    expect(on("2026-12-18", [paid("2026-12-28", { kind: "freelance", category: null })])).toBe("2026-12-24");
    // A category says what the income is, whatever its kind.
    expect(
      on("2026-12-18", [paid("2026-12-28", { kind: "salary", category: { slug: "income.freelance" } })]),
    ).toBe("2026-12-24");
  });

  test("counts a pay moved by hand for the day it was meant for", () => {
    const moved = { ...paid("2026-12-18"), scheduledDate: fromDateKey("2026-12-24") };
    expect(on("2026-12-18", [moved])).toBe("2027-01-25");
  });

  test("moves on when the income's pay day is not the one in settings", () => {
    // Paid on the 18th, while settings still say the 25th: the 24th is that same pay.
    expect(on("2026-12-18", [paid("2026-12-18")])).toBe("2027-01-25");
  });

  test("keeps next month's pay when a holiday brings it into this month", () => {
    // Paid on the 1st. January's pay falls on New Year's Day, so it comes on 31 December.
    expect(on("2026-12-01", [paid("2026-12-01")], [], 1)).toBe("2026-12-31");
  });

  test("still counts down to a second salary not paid yet", () => {
    const secondJob = { date: "2026-12-24", kind: "income", category_slug: "income.salary" };
    expect(on("2026-12-13", [paid("2026-12-15")], [secondJob])).toBe("2026-12-24");
  });
});
