import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { nextExpectedDate } from "@/lib/finance/mutations";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseBoolean,
  parseInteger,
  parseString,
  readObject,
  textResponse,
} from "@/lib/finance/mutation-input";
import { incomeKindLabel, toDateString, toMoney, toMoneyOrNull } from "@/lib/finance/serializers";
import { parseId } from "@/lib/finance/shared";

async function serialize(id: number) {
  const source = await prisma.incomeSource.findUniqueOrThrow({
    where: { id },
    include: { account: true, category: true },
  });

  return {
    id: source.id,
    name: source.name,
    kind: source.kind,
    kind_label: incomeKindLabel(source.kind),
    gross_amount_minor: toMoneyOrNull(source.grossAmountMinor),
    net_amount_minor: toMoney(source.netAmountMinor),
    currency: source.currency,
    frequency: source.frequency,
    expected_day: source.expectedDay,
    next_expected_date: toDateString(source.nextExpectedDate),
    start_date: toDateString(source.startDate),
    end_date: toDateString(source.endDate),
    is_active: source.isActive,
    notes: source.notes,
    account: source.account ? { id: source.account.id, name: source.account.name } : null,
    category: source.category ? { id: source.category.id, name: source.category.name } : null,
    occurrences: [],
  };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  try {
    const { id } = await params;
    const sourceId = parseId(id);
    if (sourceId === null) return textResponse("Not Found.", 404);

    const existing = await prisma.incomeSource.findUnique({ where: { id: sourceId } });
    if (!existing) return textResponse("Not Found.", 404);

    const body = await readObject(request);
    const data: {
      name?: string;
      netAmountMinor?: bigint;
      expectedDay?: number;
      nextExpectedDate?: Date;
      accountId?: number | null;
      isActive?: boolean;
    } = {};

    if (has(body, "name")) {
      data.name = parseString(body.name, "name", { required: true, max: 120 }) as string;
    }

    if (has(body, "net_amount_minor")) {
      const amount = parseInteger(body.net_amount_minor, "net_amount_minor", {
        required: true,
        min: 1,
      }) as number;
      data.netAmountMinor = BigInt(amount);
    }

    if (has(body, "expected_day")) {
      const day = parseInteger(body.expected_day, "expected_day", {
        required: true,
        min: 1,
      }) as number;
      if (day > 31) throw new InputError("The expected day must be between 1 and 31.");
      data.expectedDay = day;
      // Move the anchor with the day, so the schedule regenerates on the new date
      // instead of keeping last month's.
      data.nextExpectedDate = nextExpectedDate(day);
    }

    if (has(body, "account_id")) {
      const accountId = parseInteger(body.account_id, "account_id", {
        nullable: true,
        min: 1,
      }) as number | null;

      if (accountId !== null) {
        const account = await prisma.account.findFirst({
          where: { id: accountId, deletedAt: null },
          select: { id: true },
        });
        if (!account) throw new InputError("The selected account id is invalid.");
      }

      data.accountId = accountId;
    }

    if (has(body, "is_active")) {
      data.isActive = parseBoolean(body.is_active, "is_active") as boolean;
    }

    if (Object.keys(data).length === 0) {
      throw new InputError("No fields to update.");
    }

    await prisma.incomeSource.update({ where: { id: sourceId }, data });

    // Expected pays that have not happened are rebuilt from the schedule on the next
    // forecast, so clear the ones the old schedule left behind. Anything received, or
    // tied to a transaction, stays.
    if (data.expectedDay !== undefined || data.netAmountMinor !== undefined) {
      await prisma.incomeOccurrence.deleteMany({
        where: {
          incomeSourceId: sourceId,
          status: "expected",
          transactionId: null,
          expectedDate: { gt: new Date() },
        },
      });
    }

    return dataResponse(await serialize(sourceId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  try {
    const { id } = await params;
    const sourceId = parseId(id);
    if (sourceId === null) return textResponse("Not Found.", 404);

    const existing = await prisma.incomeSource.findUnique({
      where: { id: sourceId },
      select: { id: true },
    });
    if (!existing) return textResponse("Not Found.", 404);

    // Occurrences cascade with the source. Payslips keep their file and simply lose
    // the link, so deleting an income you no longer want does not throw away the
    // document it came from.
    await prisma.incomeSource.delete({ where: { id: sourceId } });

    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
