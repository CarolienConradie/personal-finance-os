import { connection } from "next/server";
import { prisma } from "@/lib/db";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseBoolean,
  readObject,
  textResponse,
} from "@/lib/finance/mutation-input";
import { parseId } from "@/lib/finance/shared";
import { mapTransaction } from "@/lib/finance/transactions";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  try {
    const { id } = await params;
    const transactionId = parseId(id);

    if (transactionId === null) {
      return textResponse("Not Found.", 404);
    }

    const transaction = await prisma.transaction.findFirst({
      where: { id: transactionId, deletedAt: null },
      select: { id: true, type: true, amountMinor: true },
    });

    if (!transaction) {
      return textResponse("Not Found.", 404);
    }

    const body = await readObject(request);
    const data: { excludeFromBudget?: boolean } = {};

    if (has(body, "exclude_from_budget")) {
      const excludeFromBudget = parseBoolean(
        body.exclude_from_budget,
        "exclude_from_budget",
      ) as boolean;

      // Mirrors canLeaveOutOfBudget() in lib/finance/api.ts. Only the outgoing leg of a
      // transfer between your own accounts qualifies: real spending always belongs to
      // an envelope, and the incoming leg is never counted as spend anyway.
      if (excludeFromBudget && transaction.type !== "transfer") {
        throw new InputError(
          "Only transfers between your own accounts can be left out of the budget.",
        );
      }

      if (excludeFromBudget && transaction.amountMinor >= 0n) {
        throw new InputError(
          "Leave out the leg the money goes out of; the incoming leg never counts as budget spend.",
        );
      }

      data.excludeFromBudget = excludeFromBudget;
    }

    if (Object.keys(data).length > 0) {
      await prisma.transaction.update({ where: { id: transaction.id }, data });
    }

    const updated = await prisma.transaction.findUniqueOrThrow({
      where: { id: transaction.id },
      include: { account: true, category: true },
    });

    return dataResponse(mapTransaction(updated));
  } catch (error) {
    return errorResponse(error);
  }
}
