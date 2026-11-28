import { connection, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { accountBalances, getLegacyAccount, mapAccount } from "@/lib/legacy/accounts";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  isRecord,
  nextMonthlyDate,
  parseBoolean,
  parseDate,
  parseInteger,
  parseString,
  readObject,
  textResponse,
} from "@/lib/legacy/mutation-input";
import { parseId } from "@/lib/legacy/shared";

const savingsProductTypes = new Set([
  "tfsa",
  "notice",
  "emergency",
  "home_deposit",
  "retirement_annuity",
  "other",
]);
const paymentStrategies = new Set(["minimum", "statement", "full_balance"]);
const creditFieldNames = [
  "credit_limit_minor",
  "statement_balance_minor",
  "minimum_payment_minor",
  "statement_day",
  "payment_due_day",
  "next_statement_date",
  "next_payment_due_date",
  "interest_rate_bps",
  "payment_strategy",
  "payment_account_id",
];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  const { id } = await params;
  const accountId = parseId(id);

  if (accountId === null) {
    return NextResponse.json({ message: "Not Found" }, { status: 404 });
  }

  const account = await getLegacyAccount(accountId);

  if (!account) {
    return NextResponse.json({ message: "Not Found" }, { status: 404 });
  }

  return NextResponse.json({ data: account });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  try {
    const { id } = await params;
    const accountId = parseId(id);

    if (accountId === null) {
      return textResponse("Not Found.", 404);
    }

    const account = await prisma.account.findFirst({
      where: { id: accountId, deletedAt: null },
      include: { savingsDetails: true, creditCardDetails: true },
    });

    if (!account) {
      return textResponse("Not Found.", 404);
    }

    const body = await readObject(request);
    const data: Prisma.AccountUncheckedUpdateInput = {};

    if (has(body, "name")) {
      data.name = parseString(body.name, "name", { required: true, max: 120 }) as string;
    }

    if (has(body, "institution")) {
      data.institution = parseString(body.institution, "institution", {
        nullable: true,
        max: 120,
      }) as string | null;
    }

    if (has(body, "account_number_last4")) {
      data.accountNumberLast4 = parseString(body.account_number_last4, "account_number_last4", {
        nullable: true,
        max: 4,
      }) as string | null;
    }

    if (has(body, "is_active")) {
      data.isActive = parseBoolean(body.is_active, "is_active") as boolean;
    }

    if (has(body, "include_in_net_worth")) {
      data.includeInNetWorth = parseBoolean(
        body.include_in_net_worth,
        "include_in_net_worth",
      ) as boolean;
    }

    if (has(body, "is_reserved")) {
      data.isReserved = parseBoolean(body.is_reserved, "is_reserved") as boolean;
    }

    if (has(body, "color")) {
      const color = parseString(body.color, "color", { nullable: true }) as string | null;

      if (color !== null && !/^#[0-9A-Fa-f]{6}$/.test(color)) {
        throw new InputError("The color field format is invalid.");
      }

      const metadata = isRecord(account.metadata) ? { ...account.metadata } : {};
      metadata.color = color;
      data.metadata = metadata as Prisma.InputJsonObject;
    }

    if (has(body, "set_balance_minor")) {
      const target = parseInteger(body.set_balance_minor, "set_balance_minor", {
        min: -99999999999,
        max: 99999999999,
      }) as number;
      const sums = await prisma.transaction.aggregate({
        where: { accountId: account.id, deletedAt: null, status: "posted" },
        _sum: { amountMinor: true },
      });
      const sumPosted = BigInt(sums._sum.amountMinor ?? 0n);
      const targetBig = BigInt(target);
      const current = account.openingBalanceMinor + sumPosted;
      const delta = targetBig - current;
      data.openingBalanceMinor = account.openingBalanceMinor + delta;
    }

    const savingsProductProvided = has(body, "savings_product_type");
    const savingsRateProvided = has(body, "savings_interest_rate_bps");
    const savingsProductType = savingsProductProvided
      ? (parseString(body.savings_product_type, "savings_product_type", {
          nullable: true,
        }) as string | null)
      : undefined;
    const savingsInterestRateBps = savingsRateProvided
      ? (parseInteger(body.savings_interest_rate_bps, "savings_interest_rate_bps", {
          nullable: true,
          min: 0,
          max: 10000,
        }) as number | null)
      : undefined;

    if (
      savingsProductType !== undefined &&
      savingsProductType !== null &&
      !savingsProductTypes.has(savingsProductType)
    ) {
      throw new InputError("The selected savings product type is invalid.");
    }

    const creditDetailRequested = creditFieldNames.some((field) => has(body, field));
    const creditValues: {
      creditLimitMinor?: bigint;
      statementBalanceMinor?: bigint;
      minimumPaymentMinor?: bigint;
      statementDay?: number | null;
      paymentDueDay?: number | null;
      nextStatementDate?: Date | null;
      nextPaymentDueDate?: Date | null;
      interestRateBps?: number | null;
      paymentStrategy?: string;
      paymentAccountId?: number | null;
    } = {};

    if (has(body, "credit_limit_minor")) {
      const value = parseInteger(body.credit_limit_minor, "credit_limit_minor", {
        nullable: true,
        min: 0,
      }) as number | null;
      creditValues.creditLimitMinor = BigInt(value ?? 0);
    }

    if (has(body, "statement_balance_minor")) {
      const value = parseInteger(body.statement_balance_minor, "statement_balance_minor", {
        nullable: true,
        min: 0,
      }) as number | null;
      creditValues.statementBalanceMinor = BigInt(value ?? 0);
    }

    if (has(body, "minimum_payment_minor")) {
      const value = parseInteger(body.minimum_payment_minor, "minimum_payment_minor", {
        nullable: true,
        min: 0,
      }) as number | null;
      creditValues.minimumPaymentMinor = BigInt(value ?? 0);
    }

    if (has(body, "statement_day")) {
      creditValues.statementDay = parseInteger(body.statement_day, "statement_day", {
        nullable: true,
        min: 1,
        max: 31,
      }) as number | null;
    }

    if (has(body, "payment_due_day")) {
      creditValues.paymentDueDay = parseInteger(body.payment_due_day, "payment_due_day", {
        nullable: true,
        min: 1,
        max: 31,
      }) as number | null;
    }

    if (has(body, "next_statement_date")) {
      creditValues.nextStatementDate = parseDate(
        body.next_statement_date,
        "next_statement_date",
        { nullable: true },
      ) as Date | null;
    }

    if (has(body, "next_payment_due_date")) {
      creditValues.nextPaymentDueDate = parseDate(
        body.next_payment_due_date,
        "next_payment_due_date",
        { nullable: true },
      ) as Date | null;
    }

    if (has(body, "interest_rate_bps")) {
      creditValues.interestRateBps = parseInteger(body.interest_rate_bps, "interest_rate_bps", {
        nullable: true,
        min: 0,
        max: 10000,
      }) as number | null;
    }

    if (has(body, "payment_strategy")) {
      const strategy = parseString(body.payment_strategy, "payment_strategy", {
        required: true,
      }) as string;

      if (!paymentStrategies.has(strategy)) {
        throw new InputError("The selected payment strategy is invalid.");
      }

      creditValues.paymentStrategy = strategy;
    }

    if (has(body, "payment_account_id")) {
      const paymentAccountId = parseInteger(body.payment_account_id, "payment_account_id", {
        nullable: true,
        min: 1,
      }) as number | null;

      if (paymentAccountId !== null) {
        const paymentAccount = await prisma.account.findUnique({
          where: { id: paymentAccountId },
          select: { id: true },
        });

        if (!paymentAccount) {
          throw new InputError("The selected payment account id is invalid.");
        }
      }

      creditValues.paymentAccountId = paymentAccountId;
    }

    const currentCredit = account.creditCardDetails[0];
    const effectiveStatementDay = has(body, "statement_day")
      ? creditValues.statementDay ?? null
      : currentCredit?.statementDay ?? null;
    const effectivePaymentDueDay = has(body, "payment_due_day")
      ? creditValues.paymentDueDay ?? null
      : currentCredit?.paymentDueDay ?? null;

    if (
      !has(body, "next_statement_date") &&
      has(body, "statement_day") &&
      effectiveStatementDay !== null
    ) {
      creditValues.nextStatementDate = nextMonthlyDate(effectiveStatementDay);
    }

    if (
      !has(body, "next_payment_due_date") &&
      has(body, "payment_due_day") &&
      effectivePaymentDueDay !== null
    ) {
      creditValues.nextPaymentDueDate = nextMonthlyDate(effectivePaymentDueDay);
    }

    await prisma.account.update({ where: { id: account.id }, data });

    if (
      (savingsProductProvided || savingsRateProvided) &&
      (account.type === "savings" || account.type === "investment")
    ) {
      const currentSavings = account.savingsDetails[0];
      const productType =
        savingsProductType !== undefined && savingsProductType !== null
          ? savingsProductType
          : currentSavings?.productType ?? "other";

      if (currentSavings) {
        await prisma.savingsDetail.update({
          where: { id: currentSavings.id },
          data: {
            productType,
            ...(savingsInterestRateBps !== undefined && savingsInterestRateBps !== null
              ? { interestRateBps: savingsInterestRateBps }
              : {}),
          },
        });
      } else {
        await prisma.savingsDetail.create({
          data: {
            accountId: account.id,
            productType,
            interestRateBps:
              savingsInterestRateBps !== undefined && savingsInterestRateBps !== null
                ? savingsInterestRateBps
                : null,
          },
        });
      }
    }

    if (creditDetailRequested && account.type === "credit_card") {
      if (currentCredit) {
        await prisma.creditCardDetail.update({
          where: { id: currentCredit.id },
          data: creditValues,
        });
      } else {
        await prisma.creditCardDetail.create({
          data: {
            accountId: account.id,
            creditLimitMinor: creditValues.creditLimitMinor ?? 0n,
            statementBalanceMinor: creditValues.statementBalanceMinor ?? 0n,
            minimumPaymentMinor: creditValues.minimumPaymentMinor ?? 0n,
            statementDay: creditValues.statementDay ?? null,
            paymentDueDay: creditValues.paymentDueDay ?? null,
            nextStatementDate: creditValues.nextStatementDate ?? null,
            nextPaymentDueDate: creditValues.nextPaymentDueDate ?? null,
            interestRateBps: creditValues.interestRateBps ?? null,
            paymentStrategy: creditValues.paymentStrategy,
            paymentAccountId: creditValues.paymentAccountId ?? null,
          },
        });
      }
    }

    const updated = await prisma.account.findUniqueOrThrow({
      where: { id: account.id },
      include: { savingsDetails: true, creditCardDetails: true },
    });
    const balances = await accountBalances([updated]);

    return dataResponse(mapAccount(updated, balances.get(updated.id) ?? 0n));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();

  const { id } = await params;
  const accountId = parseId(id);

  if (accountId === null) {
    return textResponse("Not Found.", 404);
  }

  const account = await prisma.account.findFirst({
    where: { id: accountId, deletedAt: null },
    select: { id: true },
  });

  if (!account) {
    return textResponse("Not Found.", 404);
  }

  await prisma.account.update({
    where: { id: account.id },
    data: { deletedAt: new Date() },
  });

  return new NextResponse(null, { status: 204 });
}
