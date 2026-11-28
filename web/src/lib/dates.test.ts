import { describe, expect, it } from "vitest";
import {
  addMonthsNoOverflow,
  dateKey,
  daysUntil,
  nextPaydayDetails,
  southAfricanHolidays,
} from "./dates";

describe("dates", () => {
  it("does not overflow when adding months", () => {
    expect(dateKey(addMonthsNoOverflow(new Date("2026-01-31T00:00:00.000Z"), 1))).toBe("2026-02-28");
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
