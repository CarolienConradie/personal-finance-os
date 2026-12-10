import { connection } from "next/server";
import { prisma } from "@/lib/db";
import {
  dataResponse,
  decodePathSegment,
  errorResponse,
} from "@/lib/finance/mutation-input";

function stripDetectedPrefix(pattern: string): string {
  const index = pattern.indexOf("detected:");
  return index === -1 ? pattern : pattern.slice(index + "detected:".length);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ pattern: string }> },
) {
  await connection();

  try {
    const { pattern } = await params;
    const stripped = stripDetectedPrefix(decodePathSegment(pattern));

    await prisma.dismissedRecurringPattern.deleteMany({
      where: { pattern: stripped },
    });

    return dataResponse({ pattern: stripped });
  } catch (error) {
    return errorResponse(error);
  }
}
