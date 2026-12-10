import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { handle, noContent, ValidationError } from "@/lib/finance/http";

function scoreId(value: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError("Credit score not found.", 404);
  }

  return parsed;
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    await connection();
    const { id } = await params;
    const scoreIdValue = scoreId(id);
    const score = await prisma.creditScore.findUnique({
      where: { id: scoreIdValue },
      select: { id: true },
    });

    if (!score) {
      throw new ValidationError("Credit score not found.", 404);
    }

    await prisma.creditScore.delete({ where: { id: score.id } });

    return noContent();
  });
}
