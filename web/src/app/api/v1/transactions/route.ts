import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import type { TransactionFilters } from "@/lib/legacy/api";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseDate,
  parseInteger,
  parseString,
  readObject,
} from "@/lib/legacy/mutation-input";
import { parseId } from "@/lib/legacy/shared";
import { getLegacyTransactions, mapTransaction } from "@/lib/legacy/transactions";

const transactionTypes = new Set(["income", "expense", "interest", "fee", "growth"]);

function integerParam(value: string | null): number | undefined {
  if (value === null) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export async function GET(request: NextRequest) {
  await connection();

  const searchParams = request.nextUrl.searchParams;

  const filters: TransactionFilters = {
    page: integerParam(searchParams.get("page")),
    per_page: integerParam(searchParams.get("per_page")),
    search: searchParams.get("search") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    account_id: parseId(searchParams.get("account_id")) ?? undefined,
    category_id: parseId(searchParams.get("category_id")) ?? undefined,
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
  };

  return NextResponse.json(await getLegacyTransactions(request, filters));
}

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const accountId = parseInteger(body.account_id, "account_id", {
      required: true,
      min: 1,
    }) as number;
    const categoryId = has(body, "category_id")
      ? (parseInteger(body.category_id, "category_id", {
          nullable: true,
          min: 1,
        }) as number | null)
      : null;
    const occurredOn = parseDate(body.occurred_on, "occurred_on", {
      required: true,
    }) as Date;
    const description = parseString(body.description, "description", {
      required: true,
      max: 255,
    }) as string;
    const reference = parseString(body.reference, "reference", {
      nullable: true,
      max: 255,
    });
    const notes = parseString(body.notes, "notes", {
      nullable: true,
      max: 2000,
    });
    const amountMinor = parseInteger(body.amount_minor, "amount_minor", {
      required: true,
      nonZero: true,
    }) as number;
    const type = parseString(body.type, "type", { required: true }) as string;

    if (!transactionTypes.has(type)) {
      throw new InputError("The selected type is invalid.");
    }

    const account = await prisma.account.findFirst({
      where: { id: accountId, deletedAt: null },
      select: { id: true, currency: true },
    });

    if (!account) {
      throw new InputError("The selected account id is invalid.");
    }

    if (categoryId !== null) {
      const category = await prisma.category.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });

      if (!category) {
        throw new InputError("The selected category id is invalid.");
      }
    }

    let amount = Math.abs(amountMinor);

    if (type === "expense" || type === "fee") {
      amount *= -1;
    }

    const transaction = await prisma.transaction.create({
      data: {
        accountId: account.id,
        categoryId,
        occurredOn,
        postedAt: new Date(),
        description,
        reference: reference ?? null,
        notes: notes ?? null,
        amountMinor: BigInt(amount),
        currency: account.currency,
        direction: amount >= 0 ? "credit" : "debit",
        type,
        status: "posted",
        source: "manual",
      },
      include: { account: true, category: true },
    });

    return dataResponse(mapTransaction(transaction), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
