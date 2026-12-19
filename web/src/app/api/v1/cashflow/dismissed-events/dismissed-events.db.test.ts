import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { ForecastData } from "@/lib/finance/api";
import { createAccount } from "../../../../../../test/fixtures";

const pattern = "made up gym";
let accountId: number;

/** Only the date is faked, so the database driver's own timers keep working. */
function setToday(date: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${date}T10:00:00Z`) });
}

async function addGymCharge(date: string) {
  await prisma.transaction.create({
    data: {
      accountId,
      occurredOn: new Date(`${date}T00:00:00Z`),
      description: "MADE UP GYM",
      amountMinor: BigInt(-30_000),
      direction: "debit",
      type: "expense",
      status: "posted",
      createdAt: new Date(),
    },
  });
}

/** The inferred events the Cash Flow page would list for these dates. */
async function inferredEvents(from: string, to: string) {
  const { GET } = await import("@/app/api/v1/cashflow/forecast/route");
  const response = await GET(
    new NextRequest(`http://localhost/api/v1/cashflow/forecast?from=${from}&to=${to}`),
  );
  const { data } = (await response.json()) as { data: ForecastData };
  return [
    ...new Set(data.events.filter((event) => event.kind === "detected").map((event) => event.pattern_key)),
  ];
}

async function removedEvents() {
  const { GET } = await import("@/app/api/v1/cashflow/dismissed-events/route");
  return ((await (await GET()).json()) as { data: string[] }).data;
}

async function remove() {
  const { POST } = await import("@/app/api/v1/cashflow/dismissed-events/route");
  const response = await POST(
    new Request("http://localhost/api/v1/cashflow/dismissed-events", {
      method: "POST",
      body: JSON.stringify({ pattern }),
    }),
  );
  expect(response.status).toBe(201);
}

async function restore() {
  const { DELETE } = await import("@/app/api/v1/cashflow/dismissed-events/[pattern]/route");
  const response = await DELETE(new Request("http://localhost/"), {
    params: Promise.resolve({ pattern: encodeURIComponent(pattern) }),
  });
  expect(response.status).toBe(200);
}

beforeEach(async () => {
  setToday("2026-12-10");
  accountId = (await createAccount()).id;
  for (const date of ["2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"]) {
    await addGymCharge(date);
  }
});

afterEach(() => {
  vi.useRealTimers();
});

describe("removing an inferred cash flow event", () => {
  it("takes it out of the forecast and lists it as removed", async () => {
    expect(await inferredEvents("2026-12-10", "2027-01-31")).toEqual([pattern]);

    await remove();

    expect(await inferredEvents("2026-12-10", "2027-01-31")).toEqual([]);
    expect(await removedEvents()).toEqual([pattern]);
  });

  it("keeps it removed more than 30 days later, with the charge still coming in", async () => {
    await remove();

    setToday("2027-01-15");
    await addGymCharge("2027-01-05");

    expect(await inferredEvents("2027-01-15", "2027-02-28")).toEqual([]);
    expect(await removedEvents()).toEqual([pattern]);
  });

  it("brings it back when it is restored, however long ago it was removed", async () => {
    await remove();

    setToday("2027-01-15");
    await addGymCharge("2027-01-05");
    await restore();

    expect(await inferredEvents("2027-01-15", "2027-02-28")).toEqual([pattern]);
    expect(await removedEvents()).toEqual([]);
  });

  it("can remove the same event twice", async () => {
    await remove();
    await remove();

    expect(await removedEvents()).toEqual([pattern]);
  });
});
