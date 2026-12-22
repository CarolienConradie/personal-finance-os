import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { refreshDemoData } from "@/lib/demo-refresh";
import { buildForecast, buildReconciliation } from "@/lib/finance/cashflow";

const today = new Date("2026-12-22T00:00:00.000Z");
const isGroceries = (name: string) => /grocer/i.test(name);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T08:00:00.000Z") });
  vi.stubEnv("FINANCE_DEPLOY_MODE", "demo");
  await prisma.setting.create({ data: { demoMode: true } });
  await refreshDemoData();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("the grocery bill in the demo data", () => {
  it("asks for what a weekly shop costs, once a week", async () => {
    const { events } = await buildForecast(today, addDays(today, 30));

    expect(events.filter((event) => isGroceries(event.title)).map((event) => [event.date, event.amount_minor])).toEqual([
      ["2026-12-27", -160_000],
      ["2027-01-03", -160_000],
      ["2027-01-10", -160_000],
      ["2027-01-17", -160_000],
    ]);
  });

  it("matches every shop in forecast accuracy", async () => {
    const { items } = await buildReconciliation(addDays(today, -30), today);

    const groceries = items.filter((item) => isGroceries(item.label));
    expect(groceries.map((item) => [item.status, item.forecast_minor, item.actual_minor])).toEqual(
      Array(5).fill(["matched", 160_000, 160_000]),
    );
  });
});
