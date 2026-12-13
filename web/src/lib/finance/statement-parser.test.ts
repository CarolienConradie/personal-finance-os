import { describe, expect, it } from "vitest";
import { parseStatementText } from "./statement-parser";

const discoveryHeader = '"Value Date","Value Time","Type","Description","Beneficiary or CardHolder","Amount"';

function amounts(text: string, liability: boolean) {
  return parseStatementText(text, liability).rows.map((row) => ({
    description: row.parsedDescription,
    amount: Number(row.parsedAmountMinor),
    direction: row.direction,
  }));
}

describe("parseStatementText on a card account", () => {
  it("keeps a bare positive amount as money back when the file signs purchases", () => {
    const text = [
      discoveryHeader,
      '2026-03-12,10:15:00,"Pending","ONLINE STORE Cape Town ZA","A CARDHOLDER",250.00',
      '2026-03-11,09:30:00,"Pending","ONLINE STORE Cape Town ZA","A CARDHOLDER",120.00',
      '2026-03-02,18:00:00,"Card on file","ONLINE STORE","A CARDHOLDER",-640.00',
    ].join("\n");

    expect(amounts(text, true)).toEqual([
      { description: "ONLINE STORE Cape Town ZA", amount: 25000, direction: "credit" },
      { description: "ONLINE STORE Cape Town ZA", amount: 12000, direction: "credit" },
      { description: "ONLINE STORE", amount: -64000, direction: "debit" },
    ]);
  });

  it("still reads the description when every amount is unsigned", () => {
    const text = [
      "Date,Description,Amount",
      "2026-03-01,ONLINE STORE,640.00",
      "2026-03-03,Refund ONLINE STORE,120.00",
      "2026-03-04,Payment received,3000.00",
    ].join("\n");

    expect(amounts(text, true).map((row) => row.amount)).toEqual([-64000, 12000, 300000]);
  });
});
