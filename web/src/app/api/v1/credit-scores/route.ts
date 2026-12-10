import { connection, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { addDays, dateKey } from "@/lib/dates";
import type { CreditScore, CreditScoresData } from "@/lib/finance/api";
import {
  handle,
  hasKey,
  json,
  nullableString,
  readJsonObject,
  requiredDate,
  requiredInt,
  requiredStringArray,
  ValidationError,
} from "@/lib/finance/http";
import { creditScoreBandFor, creditScoreBandLabel, serializeCreditScore } from "@/lib/finance/serialize";
import {
  creditScoreBands,
  stringArrayOrNull,
  toDateString,
  toIsoString,
} from "@/lib/finance/serializers";

export async function POST(request: Request) {
  return handle(async () => {
    await connection();
    const body = await readJsonObject(request);

    const score = requiredInt(body.score, "score", 0, 740);
    const recordedOn = requiredDate(body.recorded_on, "recorded_on");

    if (dateKey(recordedOn) > dateKey(new Date())) {
      throw new ValidationError("The recorded on field must be a date before or equal to today.");
    }

    let bureau = "Experian";

    if (body.bureau !== undefined) {
      if (typeof body.bureau !== "string" || body.bureau.length > 50) {
        throw new ValidationError("The bureau field must be a string of at most 50 characters.");
      }

      bureau = body.bureau;
    }

    const notes = nullableString(body.notes, "notes", 2000);
    let factors: string[] | null = null;

    if (hasKey(body, "factors") && body.factors !== null) {
      factors = requiredStringArray(body.factors, "factors", 120);
    }

    const band = creditScoreBandFor(score).key;
    const existing = await prisma.creditScore.findFirst({
      where: {
        bureau,
        recordedOn: { gte: recordedOn, lt: addDays(recordedOn, 1) },
      },
    });

    const data = {
      score,
      band,
      source: "manual",
      notes: notes ?? null,
      factors: factors === null ? Prisma.DbNull : factors,
    };

    if (existing) {
      const updated = await prisma.creditScore.update({
        where: { id: existing.id },
        data,
      });

      return json({ data: serializeCreditScore(updated) });
    }

    const created = await prisma.creditScore.create({
      data: {
        ...data,
        bureau,
        recordedOn,
        createdAt: new Date(),
      },
    });

    return json({ data: serializeCreditScore(created) }, 201);
  });
}

export async function GET() {
  await connection();

  const scores = await prisma.creditScore.findMany({
    orderBy: [{ recordedOn: "desc" }, { id: "desc" }],
  });

  const mapScore = (score: (typeof scores)[number]): CreditScore => {
    const band = score.band ?? creditScoreBandFor(score.score).key;

    return {
      id: score.id,
      score: score.score,
      bureau: score.bureau,
      band,
      band_label: creditScoreBandLabel(band, score.score),
      recorded_on: toDateString(score.recordedOn) ?? "",
      source: score.source,
      notes: score.notes,
      factors: stringArrayOrNull(score.factors),
      created_at: toIsoString(score.createdAt),
    };
  };

  const latest = scores[0] ? mapScore(scores[0]) : null;
  const previous = scores[1] ? mapScore(scores[1]) : null;
  const history = [...scores]
    .sort((left, right) => left.recordedOn.getTime() - right.recordedOn.getTime())
    .map(mapScore);

  const data: CreditScoresData = {
    latest,
    previous,
    change: latest && previous ? latest.score - previous.score : null,
    average:
      scores.length === 0
        ? null
        : Math.round(
            scores.reduce((total, score) => total + score.score, 0) / scores.length,
          ),
    scale: { min: 0, max: 740 },
    bands: creditScoreBands,
    history,
  };

  return NextResponse.json({ data });
}
