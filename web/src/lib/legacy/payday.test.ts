import { describe, expect, test } from "vitest";
import { dateKey, fromDateKey, previousBusinessDay } from "@/lib/dates";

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
