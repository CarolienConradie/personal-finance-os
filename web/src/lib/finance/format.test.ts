import { describe, expect, it } from "vitest";
import { parseRandInput } from "./format";

describe("parseRandInput", () => {
  it.each([
    ["53000.00", 5_300_000],
    ["53000", 5_300_000],
    ["53,000.00", 5_300_000],
    ["53 000,00", 5_300_000],
    ["R 53 000,00", 5_300_000],
    ["R 53 000,00", 5_300_000],
    ["53000,00", 5_300_000],
    ["5568,72", 556_872],
    ["5,5", 550],
    ["53,000", 5_300_000],
    ["1,250,000", 125_000_000],
    ["1.250.000", 125_000_000],
    ["1.250.000,50", 125_000_050],
    ["-250,75", -25_075],
    ["0", 0],
  ])("reads %j as %i cents", (input, expected) => {
    expect(parseRandInput(input)).toBe(expected);
  });

  it.each(["", "   ", "R", "50k", "abc", "1,2,3", "12..5", "--5"])("rejects %j", (input) => {
    expect(parseRandInput(input)).toBeNull();
  });
});
