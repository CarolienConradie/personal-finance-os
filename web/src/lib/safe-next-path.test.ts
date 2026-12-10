import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next-path";
const base = new URL("https://demo.example.test/demo");

describe("safeNextPath", () => {
  it("keeps a page on this site", () => {
    expect(safeNextPath("/budget?month=2026-12", base)).toBe("/budget?month=2026-12");
  });

  it("sends anything else to the dashboard", () => {
    expect(safeNextPath(null, base)).toBe("/");
    expect(safeNextPath("https://evil.example/", base)).toBe("/");
    expect(safeNextPath("//evil.example/", base)).toBe("/");
    expect(safeNextPath("/\\evil.example/", base)).toBe("/");
  });
});
