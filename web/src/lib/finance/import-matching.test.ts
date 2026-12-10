import { describe, expect, it } from "vitest";
import { lookupWindow, merchantWords, pickPendingToSettle } from "@/lib/finance/import-matching";

const day = (date: string) => new Date(`${date}T00:00:00Z`);
const pending = (id: number, date: string, description: string, amountMinor = -5000n) => ({
  id,
  occurredOn: day(date),
  amountMinor,
  description,
});

describe("merchantWords", () => {
  it("keeps the words that can name a merchant", () => {
    expect(merchantWords("POS PURCHASE PARKING GARAGE 4402 CPT")).toEqual(["parking", "garage"]);
  });
});

describe("pickPendingToSettle", () => {
  const line = { occurredOn: day("2026-11-12"), amountMinor: -5000n, description: "PARKING GARAGE CPT" };

  it("prefers the pending charge from the same merchant over an earlier one", () => {
    const candidates = [pending(1, "2026-11-10", "BOOKSHOP LTD"), pending(2, "2026-11-11", "PARKING GARAGE")];
    expect(pickPendingToSettle(candidates, line, new Set())?.id).toBe(2);
  });

  it("still settles a charge the bank reworded completely", () => {
    const candidates = [pending(1, "2026-11-10", "PG*7781 CPT")];
    expect(pickPendingToSettle(candidates, line, new Set())?.id).toBe(1);
  });

  it("takes the closer date when nothing names the merchant", () => {
    const candidates = [pending(1, "2026-11-08", "XYZ"), pending(2, "2026-11-11", "ABC")];
    expect(pickPendingToSettle(candidates, line, new Set())?.id).toBe(2);
  });

  it("needs the exact amount, a date within five days, and a charge not already settled", () => {
    expect(pickPendingToSettle([pending(1, "2026-11-11", "PARKING GARAGE", -5001n)], line, new Set())).toBeUndefined();
    expect(pickPendingToSettle([pending(1, "2026-11-06", "PARKING GARAGE")], line, new Set())).toBeUndefined();
    expect(pickPendingToSettle([pending(1, "2026-11-11", "PARKING GARAGE")], line, new Set([1]))).toBeUndefined();
  });
});

describe("lookupWindow", () => {
  it("covers the batch's dates and a week either side", () => {
    expect(lookupWindow([day("2026-11-12"), day("2026-11-03")])).toEqual({
      from: day("2026-10-27"),
      to: day("2026-11-20"),
    });
    expect(lookupWindow([])).toBeNull();
  });
});
