import { connection } from "next/server";
import { prisma } from "@/lib/db";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseBoolean,
  parseInteger,
  readObject,
  textResponse,
} from "@/lib/legacy/mutation-input";
import { createMerchantRule, merchantPatternFor } from "@/lib/legacy/merchant-rules";
import { parseId } from "@/lib/legacy/shared";
import { mapTransaction } from "@/lib/legacy/transactions";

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
    });

    if (!transaction) {
      return textResponse("Not Found.", 404);
    }

    const body = await readObject(request);
    const categoryId = parseInteger(body.category_id, "category_id", {
      required: true,
      min: 1,
    }) as number;
    const applyFuture = has(body, "apply_future")
      ? (parseBoolean(body.apply_future, "apply_future") as boolean)
      : false;
    const applyExisting = has(body, "apply_existing")
      ? (parseBoolean(body.apply_existing, "apply_existing") as boolean)
      : false;

    const category = await prisma.category.findUnique({
      where: { id: categoryId },
    });

    if (!category) {
      throw new InputError("The selected category id is invalid.");
    }

    if (applyFuture && category.type !== "expense") {
      throw new InputError("Future merchant rules must assign an expense category.");
    }

    await prisma.transaction.update({
      where: { id: transaction.id },
      data: { categoryId: category.id },
    });

    if (applyFuture) {
      await createMerchantRule(
        merchantPatternFor(transaction),
        category,
        transaction.accountId,
        applyExisting,
      );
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
