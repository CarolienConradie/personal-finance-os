import { describe, expect, it } from "vitest";
import { lastSeenOn, nextDateForCadence, staleIncomeOccurrences } from "@/lib/finance/cashflow";

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const key = (date: Date) => date.toISOString().slice(0, 10);

describe("nextDateForCadence", () => {
  // A card fee charged on the last day of every month, last seen on 31 October.
  const monthEndFee = (today: string, grace = 14) =>
    key(nextDateForCadence("monthly", 31, day(today), day("2026-10-31"), grace));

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
    expect(
      key(nextDateForCadence("monthly", 31, day("2026-11-30"), day("2026-11-30"), 14)),
    ).toBe("2026-12-31");
  });

  it("uses the cadence's own grace for weekly payments", () => {
    // Last seen Monday 23 November, so due Monday 30 November.
    const weekly = (today: string) =>
      key(nextDateForCadence("weekly", 23, day(today), day("2026-11-23"), 3));

    expect(weekly("2026-11-30")).toBe("2026-11-30");
    expect(weekly("2026-12-03")).toBe("2026-12-03");
    expect(weekly("2026-12-04")).toBe("2026-12-07");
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
