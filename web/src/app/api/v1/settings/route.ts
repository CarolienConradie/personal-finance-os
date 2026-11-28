import { connection, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import {
  dataResponse,
  errorResponse,
  has,
  parseInteger,
  readObject,
  textResponse,
} from "@/lib/legacy/mutation-input";
import { getLegacySettings } from "@/lib/legacy-dashboard";

export async function GET() {
  await connection();

  return NextResponse.json({ data: await getLegacySettings() });
}

export async function PATCH(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const data: Prisma.SettingUncheckedUpdateInput = {};

    if (has(body, "savings_goal_minor")) {
      const savingsGoalMinor = parseInteger(body.savings_goal_minor, "savings_goal_minor", {
        nullable: true,
        min: 0,
      });
      data.savingsGoalMinor =
        savingsGoalMinor === null || savingsGoalMinor === undefined
          ? null
          : BigInt(savingsGoalMinor);
    }

    const setting = await prisma.setting.findFirst();

    if (!setting) {
      return textResponse("Settings not found.", 404);
    }

    const updated = await prisma.setting.update({
      where: { id: setting.id },
      data,
    });

    return dataResponse({
      savings_goal_minor: updated.savingsGoalMinor === null ? null : Number(updated.savingsGoalMinor),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
