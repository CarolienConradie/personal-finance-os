import { afterEach, describe, expect, it, vi } from "vitest";
import { accountFilterLabel, filterAccountOrder, toggleAccountId } from "./account-filter";
import { api } from "./api";
import { parseIdList } from "./shared";

const accounts = [
  { id: 1, name: "Everyday account", is_active: true },
  { id: 2, name: "Old cheque account", is_active: false },
  { id: 3, name: "Savings pot", is_active: true },
];

describe("toggleAccountId", () => {
  it("picks an account that was not picked, keeping the ids in order", () => {
    expect(toggleAccountId([5], 2)).toEqual([2, 5]);
  });

  it("unpicks an account that was picked", () => {
    expect(toggleAccountId([2, 5], 5)).toEqual([2]);
  });

  it("leaves the list it was given alone", () => {
    const picked = [3, 1];
    toggleAccountId(picked, 2);
    expect(picked).toEqual([3, 1]);
  });
});

describe("accountFilterLabel", () => {
  it("says all accounts when none is picked", () => {
    expect(accountFilterLabel([], accounts)).toBe("All accounts");
  });

  it("names the one account picked", () => {
    expect(accountFilterLabel([3], accounts)).toBe("Savings pot");
  });

  it("counts the accounts when several are picked", () => {
    expect(accountFilterLabel([1, 3], accounts)).toBe("2 accounts");
  });

  it("still says something before the accounts have loaded", () => {
    expect(accountFilterLabel([3], [])).toBe("1 account");
  });
});

describe("filterAccountOrder", () => {
  it("puts closed accounts after open ones and keeps the order otherwise", () => {
    expect(filterAccountOrder(accounts).map((account) => account.id)).toEqual([1, 3, 2]);
  });
});

describe("parseIdList", () => {
  it.each([
    [[], []],
    [["4"], [4]],
    [["4", "9"], [4, 9]],
    [["4,9"], [4, 9]],
    [["4, 9", "12"], [4, 9, 12]],
    [["4", "4,9"], [4, 9]],
    [["abc", "0", "-3", "", "7"], [7]],
  ])("reads %j as %j", (values, expected) => {
    expect(parseIdList(values)).toEqual(expected);
  });
});

describe("api.transactions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function requestedUrl() {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    return () => String((fetchMock.mock.calls[0] as unknown[])[0]);
  }

  it("sends each picked account as its own account_id", async () => {
    const url = requestedUrl();
    await api.transactions({ page: 2, account_ids: [3, 7] });
    expect(url()).toBe("/api/v1/transactions?page=2&account_id=3&account_id=7");
  });

  it("sends no account_id when none is picked", async () => {
    const url = requestedUrl();
    await api.transactions({ page: 1, account_ids: [] });
    expect(url()).toBe("/api/v1/transactions?page=1");
  });
});
