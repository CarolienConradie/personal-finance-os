import { describe, expect, test } from "vitest";
import { planInForce, reservedForMonth } from "@/lib/finance/budgets";

const plan = (month: string) => ({ periodStart: new Date(`${month}-01T00:00:00.000Z`), month });
const month = (m: string) => new Date(`${m}-01T00:00:00.000Z`);

describe("planInForce", () => {
  const plans = [plan("2026-03"), plan("2026-09"), plan("2026-11")];

  test("a month before any plan has none", () => {
    expect(planInForce(plans, month("2026-01"))).toBeUndefined();
    expect(planInForce(plans, month("2026-02"))).toBeUndefined();
  });

  test("a month runs on the plan saved for it", () => {
    expect(planInForce(plans, month("2026-03"))?.month).toBe("2026-03");
    expect(planInForce(plans, month("2026-11"))?.month).toBe("2026-11");
  });

  test("a plan carries forward until a newer one replaces it", () => {
    expect(planInForce(plans, month("2026-04"))?.month).toBe("2026-03");
    expect(planInForce(plans, month("2026-08"))?.month).toBe("2026-03");
    expect(planInForce(plans, month("2026-09"))?.month).toBe("2026-09");
    expect(planInForce(plans, month("2026-10"))?.month).toBe("2026-09");
    expect(planInForce(plans, month("2026-12"))?.month).toBe("2026-11");
  });

  test("editing the newest plan never reaches earlier months", () => {
    const edited = [plan("2026-03"), plan("2026-09"), { ...plan("2026-11"), edited: true }];
    expect(planInForce(edited, month("2026-08"))).toHaveProperty("month", "2026-03");
    expect(planInForce(edited, month("2026-10"))).toHaveProperty("month", "2026-09");
  });

  test("no plans at all means no month has one", () => {
    expect(planInForce([], month("2026-11"))).toBeUndefined();
  });
});


describe("reservedForMonth", () => {
  const nov1 = new Date("2026-11-01T00:00:00.000Z");
  const nov30 = new Date("2026-11-30T00:00:00.000Z");
  const cheque = 9;
  const card = 11;

  const due = (date: string, rands: number, title: string, kind = "recurring") => ({
    date,
    kind,
    title,
    amount_minor: -rands * 100,
    account_id: cheque,
  });
  let nextId = 1;
  const spent = (date: string, rands: number, description: string, accountId = cheque) => ({
    id: nextId++,
    accountId,
    occurredOn: new Date(`${date}T00:00:00.000Z`),
    description,
    amountMinor: BigInt(-rands * 100),
  });

  test("nothing paid yet: the whole commitment is reserved", () => {
    const reserved = reservedForMonth([due("2026-11-25", 5000, "Flat repayment")], [], nov1, nov30);
    expect(reserved).toBe(500000n);
  });

  test("paid on the day from the same account: nothing left to reserve", () => {
    const reserved = reservedForMonth(
      [due("2026-11-25", 5000, "Flat repayment to family")],
      [spent("2026-11-25", 5000, "Family Flat AfBetaling")],
      nov1,
      nov30,
    );
    expect(reserved).toBe(0n);
  });

  test("paid early from a different account still counts — a debit order settled on the card", () => {
    // A debit set against one account but settled from another a week before it was
    // due: the account the obligation names is a preference when matching, not a rule.
    const reserved = reservedForMonth(
      [due("2026-11-20", 722.2, "RSAweb Internet payment")],
      [spent("2026-11-13", 722.2, "Zapper1*RSAWEB Internet", card)],
      nov1,
      nov30,
    );
    expect(reserved).toBe(0n);
  });

  test("an unrelated purchase of a similar amount weeks away does not pay it off", () => {
    const reserved = reservedForMonth(
      [due("2026-11-25", 500, "TFSA Savings Transfer")],
      [spent("2026-11-03", 480, "Woolworths Food")],
      nov1,
      nov30,
    );
    expect(reserved).toBe(50000n);
  });

  test("one payment settles one commitment, not several of the same size", () => {
    const reserved = reservedForMonth(
      [
        due("2026-11-25", 500, "TFSA Savings Transfer"),
        due("2026-11-25", 500, "90-Day Savings Transfer"),
      ],
      [spent("2026-11-25", 500, "TFSA transfer")],
      nov1,
      nov30,
    );
    expect(reserved).toBe(50000n);
  });

  test("inferred items stay reserved: nothing has been seen to settle a guess", () => {
    const reserved = reservedForMonth(
      [due("2026-11-29", 340, "Monthly Account Fee", "detected")],
      [spent("2026-11-29", 340, "Monthly Account Fee")],
      nov1,
      nov30,
    );
    expect(reserved).toBe(34000n);
  });

  test("income and card repayments are never reserved against the budget", () => {
    const reserved = reservedForMonth(
      [
        { ...due("2026-11-25", 27309, "Acme salary", "income"), amount_minor: 2730900 },
        due("2026-11-25", 7600, "Credit card payment", "credit_card"),
      ],
      [],
      nov1,
      nov30,
    );
    expect(reserved).toBe(0n);
  });
});
