import { describe, expect, it } from "vitest";
import { readTransactionView, transactionViewQuery } from "./transaction-view";

function read(query: string) {
  return readTransactionView(new URLSearchParams(query));
}

describe("readTransactionView", () => {
  it("shows everything when the URL has no filters", () => {
    expect(read("")).toEqual({ search: "", type: "", accountIds: [] });
  });

  it("reads the search, the type and every account", () => {
    expect(read("search=corner%20coffee&type=expense&account=7&account=3")).toEqual({
      search: "corner coffee",
      type: "expense",
      accountIds: [3, 7],
    });
  });

  it("reads a hand-typed comma list of accounts", () => {
    expect(read("account=7,3").accountIds).toEqual([3, 7]);
  });

  it("drops a type the page does not offer", () => {
    expect(read("type=refund").type).toBe("");
  });

  it("drops account ids that are not ids", () => {
    expect(read("account=abc&account=0&account=5").accountIds).toEqual([5]);
  });
});

describe("transactionViewQuery", () => {
  it("is empty when nothing is filtered", () => {
    expect(transactionViewQuery({ search: "", type: "", accountIds: [] })).toBe("");
  });

  it("writes each account as its own parameter", () => {
    expect(transactionViewQuery({ search: "", type: "income", accountIds: [3, 7] })).toBe(
      "type=income&account=3&account=7",
    );
  });

  it.each([
    "",
    "type=fee",
    "search=rent+%26+rates",
    "search=coffee&type=expense&account=2&account=9",
  ])("reads back what it wrote for %j", (query) => {
    expect(transactionViewQuery(read(query))).toBe(query);
  });
});
