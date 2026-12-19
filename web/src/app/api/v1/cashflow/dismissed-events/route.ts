import { connection, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  dataResponse,
  errorResponse,
  isRecord,
  parseString,
  readObject,
} from "@/lib/finance/mutation-input";

function stripDetectedPrefix(pattern: string): string {
  const index = pattern.indexOf("detected:");
  return index === -1 ? pattern : pattern.slice(index + "detected:".length);
}

export async function GET() {
  await connection();

  const rows = await prisma.dismissedRecurringPattern.findMany({
    orderBy: { pattern: "asc" },
    select: { pattern: true },
  });

  return NextResponse.json({ data: rows.map((row) => row.pattern) });
}

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const pattern = parseString(body.pattern, "pattern", {
      required: true,
      max: 200,
    }) as string;
    const stripped = stripDetectedPrefix(pattern);

    // It stays removed until it is restored, so removing it again changes nothing.
    const dismissed = await prisma.dismissedRecurringPattern.upsert({
      where: { pattern: stripped },
      create: { pattern: stripped, createdAt: new Date() },
      update: {},
    });

    const reminders = await prisma.reminder.findMany({
      where: { status: { in: ["pending", "sent"] } },
      select: { id: true, metadata: true },
    });
    const reminderIds = reminders
      .filter((reminder) => isRecord(reminder.metadata) && reminder.metadata.key === stripped)
      .map((reminder) => reminder.id);

    if (reminderIds.length > 0) {
      await prisma.reminder.updateMany({
        where: { id: { in: reminderIds } },
        data: { status: "dismissed" },
      });
    }

    return dataResponse({ pattern: dismissed.pattern }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
