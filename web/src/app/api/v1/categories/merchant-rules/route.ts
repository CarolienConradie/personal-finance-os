import { connection } from "next/server";
import { prisma } from "@/lib/db";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseBoolean,
  parseInteger,
  parseString,
  readObject,
} from "@/lib/finance/mutation-input";
import { createMerchantRule } from "@/lib/finance/merchant-rules";

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const pattern = parseString(body.pattern, "pattern", {
      required: true,
      max: 200,
    }) as string;
    const categoryId = parseInteger(body.category_id, "category_id", {
      required: true,
      min: 1,
    }) as number;
    const accountId = has(body, "account_id")
      ? (parseInteger(body.account_id, "account_id", {
          nullable: true,
          min: 1,
        }) as number | null)
      : null;
    const applyExisting = has(body, "apply_existing")
      ? (parseBoolean(body.apply_existing, "apply_existing") as boolean)
      : true;

    const category = await prisma.category.findUnique({
      where: { id: categoryId },
    });

    if (!category) {
      throw new InputError("The selected category id is invalid.");
    }

    if (category.type !== "expense") {
      throw new InputError("Merchant rules must assign an expense category.");
    }

    if (accountId !== null) {
      const account = await prisma.account.findUnique({
        where: { id: accountId },
        select: { id: true },
      });

      if (!account) {
        throw new InputError("The selected account id is invalid.");
      }
    }

    const result = await createMerchantRule(pattern, category, accountId, applyExisting);

    return dataResponse(
      {
        id: result.rule.id,
        pattern: result.rule.pattern,
        category_id: result.rule.categoryId,
        updated_transactions: result.updated,
      },
      201,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
