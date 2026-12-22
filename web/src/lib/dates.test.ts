import { describe, expect, it } from "vitest";
import {
  addMonthsNoOverflow,
  dateKey,
  daysUntil,
  monthlyDateFrom,
  nextPaydayDetails,
  southAfricanHolidays,
} from "./dates";

describe("dates", () => {
  it("does not overflow when adding months", () => {
    expect(dateKey(addMonthsNoOverflow(new Date("2026-01-31T00:00:00.000Z"), 1))).toBe("2026-02-28");
  });

  it.each([
    ["2026-12-25", 25, "2026-12-25"],
    ["2026-12-22", 22, "2026-12-22"],
    ["2026-11-25", 25, "2026-12-25"],
    ["2026-12-21", 21, "2027-01-21"],
    ["2025-01-31", 31, "2026-12-31"],
    // Brought forward from the 25th for a weekend, so the next one is a month later.
    ["2026-12-21", 25, "2027-01-25"],
  ])("finds when %s, on day %d of the month, is next due", (saved, day, expected) => {
    const today = new Date("2026-12-22T08:00:00.000Z");
    expect(dateKey(monthlyDateFrom(new Date(`${saved}T00:00:00.000Z`), day, today))).toBe(expected);
  });

  it("keeps to the last day of a short month without staying on it", () => {
    const saved = new Date("2026-01-31T00:00:00.000Z");
    const on = (today: string) => dateKey(monthlyDateFrom(saved, 31, new Date(`${today}T08:00:00.000Z`)));
    expect([on("2026-02-10"), on("2026-03-10")]).toEqual(["2026-02-28", "2026-03-31"]);
  });

  it("includes South African public holidays", () => {
    expect(southAfricanHolidays(2026).has("2026-12-25")).toBe(true);
  });

  it("moves Christmas payday to the previous business day", () => {
    const details = nextPaydayDetails(new Date("2026-11-26T12:00:00.000Z"), 25);
    expect(dateKey(details.nominalDate)).toBe("2026-12-25");
    expect(dateKey(details.date)).toBe("2026-12-24");
    expect(details.adjusted).toBe(true);
    expect(details.reason).toBe("public_holiday");
  });

  it("counts days to the adjusted payday", () => {
    const from = new Date("2026-11-26T12:00:00.000Z");
    const details = nextPaydayDetails(from, 25);
    expect(daysUntil(from, details.date)).toBe(28);
  });
});
