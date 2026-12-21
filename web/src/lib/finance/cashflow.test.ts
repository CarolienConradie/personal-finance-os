import { describe, expect, it } from "vitest";
import {
  datesForCadence,
  lastSeenOn,
  receivedIncomeMatch,
  staleIncomeOccurrences,
} from "@/lib/finance/cashflow";

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const key = (date: Date) => date.toISOString().slice(0, 10);

describe("datesForCadence", () => {
  /** Only the next one, by not looking past today. */
  const next = (cadence: string, dayOfMonth: number, today: string, lastSeen: string, grace: number) =>
    key(datesForCadence(cadence, dayOfMonth, day(today), day(lastSeen), grace, day(today))[0]);

  // A card fee charged on the last day of every month, last seen on 31 October.
  const monthEndFee = (today: string, grace = 14) =>
    next("monthly", 31, today, "2026-10-31", grace);

  it("keeps a payment due today that has not been seen yet", () => {
    expect(monthEndFee("2026-11-30")).toBe("2026-11-30");
  });

  it("forecasts a payment that is still to come on its own day", () => {
    expect(monthEndFee("2026-11-20")).toBe("2026-11-30");
  });

  it("keeps a late payment due today while it is within its grace", () => {
    expect(monthEndFee("2026-12-03")).toBe("2026-12-03");
    expect(monthEndFee("2026-12-14")).toBe("2026-12-14");
  });

  it("takes a payment as skipped once it is past its grace", () => {
    expect(monthEndFee("2026-12-15")).toBe("2026-12-31");
  });

  it("moves on to the next one once the payment is seen", () => {
    expect(next("monthly", 31, "2026-11-30", "2026-11-30", 14)).toBe("2026-12-31");
  });

  it("uses the cadence's own grace for weekly payments", () => {
    // Last seen Monday 23 November, so due Monday 30 November.
    const weekly = (today: string) => next("weekly", 23, today, "2026-11-23", 3);

    expect(weekly("2026-11-30")).toBe("2026-11-30");
    expect(weekly("2026-12-03")).toBe("2026-12-03");
    expect(weekly("2026-12-04")).toBe("2026-12-07");
  });

  it("repeats on its own day, whatever the length of the month", () => {
    const dates = datesForCadence("monthly", 31, day("2026-12-03"), day("2026-10-31"), 14, day("2027-03-31"));

    // November's is late, so it shows today, and the rest keep to the end of the month.
    expect(dates.map(key)).toEqual(["2026-12-03", "2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
  });
});

describe("lastSeenOn", () => {
  // A R350 online course billed to the card every month, last cleared on 16 October.
  const card = 11;
  const seen = (description: string, amountMinor: bigint, accountId = card) =>
    key(
      lastSeenOn("online courses usd", 35000, card, day("2026-10-16"), [
        { accountId, occurredOn: day("2026-11-16"), description, amountMinor },
      ]),
    );

  it("counts the same charge worded differently while it is pending", () => {
    expect(seen("ONLINE-COURSES +16509639884 US", -36125n)).toBe("2026-11-16");
  });

  it("ignores a charge on another account", () => {
    expect(seen("ONLINE-COURSES +16509639884 US", -36125n, 9)).toBe("2026-10-16");
  });

  it("ignores a charge far from the usual amount", () => {
    expect(seen("ONLINE-COURSES ANNUAL PLAN", -420000n)).toBe("2026-10-16");
  });

  it("ignores a charge that does not name the merchant", () => {
    expect(seen("CORNER CAFE", -35000n)).toBe("2026-10-16");
  });
});

describe("staleIncomeOccurrences", () => {
  // The schedule pays on the 24th (Christmas moves the 25th a day earlier).
  const scheduled = new Set(["2026-12-24"]);

  it("keeps a pay moved by hand, judged by the slot it was moved from", () => {
    const moved = { id: 1, expectedDate: day("2026-12-18"), scheduledDate: day("2026-12-24") };
    expect(staleIncomeOccurrences([moved], scheduled)).toEqual([]);
  });

  it("drops a pay the schedule no longer has", () => {
    const leftover = { id: 2, expectedDate: day("2026-12-17"), scheduledDate: null };
    expect(staleIncomeOccurrences([leftover], scheduled)).toEqual([2]);
  });

  it("drops a moved pay once its own slot leaves the schedule", () => {
    const moved = { id: 3, expectedDate: day("2026-12-18"), scheduledDate: day("2026-12-17") };
    expect(staleIncomeOccurrences([moved], scheduled)).toEqual([3]);
  });
});

describe("receivedIncomeMatch", () => {
  // A made-up December salary of R25 000, due on the 24th because the 25th is Christmas.
  const december = { expectedDate: day("2026-12-24"), expectedAmountMinor: 2500000n };
  const landed = (date: string, amountMinor: bigint) => ({ occurredOn: day(date), amountMinor });

  it("takes a salary paid early for the pay it was meant to be", () => {
    const salary = landed("2026-12-18", 2540000n);
    expect(receivedIncomeMatch(december, [salary], day("2026-12-18"))).toBe(salary);
  });

  it("does not take interest landing before payday for the salary", () => {
    expect(receivedIncomeMatch(december, [landed("2026-12-20", 1250n)], day("2026-12-20"))).toBeNull();
  });

  it("leaves an early pay far off the amount to settle on its day", () => {
    // A 13th cheque paid with the salary doubles it.
    const doubled = landed("2026-12-18", 5000000n);
    expect(receivedIncomeMatch(december, [doubled], day("2026-12-18"))).toBeNull();
    expect(receivedIncomeMatch(december, [doubled], day("2026-12-24"))).toBe(doubled);
  });

  it("prefers the amount closest to what was expected", () => {
    const interest = landed("2026-12-24", 1250n);
    const salary = landed("2026-12-23", 2500000n);
    expect(receivedIncomeMatch(december, [interest, salary], day("2026-12-24"))).toBe(salary);
  });

  it("finds nothing when nothing has landed", () => {
    expect(receivedIncomeMatch(december, [], day("2026-12-24"))).toBeNull();
  });
});
