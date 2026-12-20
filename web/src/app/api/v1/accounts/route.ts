import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAccounts, mapAccount } from "@/lib/finance/accounts";
import { accountBalances } from "@/lib/finance/balances";
import {
  InputError,
  dataResponse,
  errorResponse,
  has,
  parseBoolean,
  parseDate,
  parseInteger,
  parseString,
  readObject,
} from "@/lib/finance/mutation-input";

const accountTypes = new Set(["cheque", "savings", "credit_card", "investment", "loan", "cash"]);
const savingsProductTypes = new Set([
  "tfsa",
  "notice",
  "emergency",
  "home_deposit",
  "retirement_annuity",
  "other",
]);

export async function GET(request: NextRequest) {
  await connection();

  const searchParams = request.nextUrl.searchParams;
  const activeOnly = searchParams.get("active_only");
  const type = searchParams.get("type");

  const data = await getAccounts({
    activeOnly: activeOnly !== "false" && activeOnly !== "0",
    type: type && type !== "" ? type : null,
  });

  return NextResponse.json({ data });
}

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const name = parseString(body.name, "name", { required: true, max: 120 }) as string;
    const type = parseString(body.type, "type", { required: true }) as string;

    if (!accountTypes.has(type)) {
      throw new InputError("The selected type is invalid.");
    }

    const subtype = parseString(body.subtype, "subtype", { nullable: true, max: 32 });
    const institution = parseString(body.institution, "institution", { nullable: true, max: 120 });
    const accountNumberLast4 = parseString(body.account_number_last4, "account_number_last4", {
      nullable: true,
      max: 4,
    });
    const currencyValue = has(body, "currency")
      ? (parseString(body.currency, "currency", { required: true }) as string)
      : undefined;

    if (currencyValue !== undefined && currencyValue.length !== 3) {
      throw new InputError("The currency field must be 3 characters.");
    }

    const openingBalanceMinor = parseInteger(
      body.opening_balance_minor,
      "opening_balance_minor",
      { required: true, min: -99999999999, max: 99999999999 },
    ) as number;
    const openingDate = parseDate(body.opening_date, "opening_date", { nullable: true });
    const isActive = has(body, "is_active") ? parseBoolean(body.is_active, "is_active") : undefined;
    const includeInNetWorth = has(body, "include_in_net_worth")
      ? parseBoolean(body.include_in_net_worth, "include_in_net_worth")
      : undefined;
    const isReserved = has(body, "is_reserved")
      ? parseBoolean(body.is_reserved, "is_reserved")
      : undefined;
    const notes = parseString(body.notes, "notes", { nullable: true, max: 2000 });
    const color = has(body, "color")
      ? (parseString(body.color, "color", { nullable: true }) as string | null)
      : undefined;

    if (color !== undefined && color !== null && !/^#[0-9A-Fa-f]{6}$/.test(color)) {
      throw new InputError("The color field format is invalid.");
    }

    const creditLimitMinor = has(body, "credit_limit_minor")
      ? (parseInteger(body.credit_limit_minor, "credit_limit_minor", {
          nullable: true,
          min: 0,
        }) as number | null)
      : undefined;
    const statementDay = has(body, "statement_day")
      ? (parseInteger(body.statement_day, "statement_day", {
          nullable: true,
          min: 1,
          max: 31,
        }) as number | null)
      : undefined;
    const paymentDueDay = has(body, "payment_due_day")
      ? (parseInteger(body.payment_due_day, "payment_due_day", {
          nullable: true,
          min: 1,
          max: 31,
        }) as number | null)
      : undefined;
    const savingsProductType = has(body, "savings_product_type")
      ? (parseString(body.savings_product_type, "savings_product_type", {
          nullable: true,
        }) as string | null)
      : undefined;
    const savingsInterestRateBps = has(body, "savings_interest_rate_bps")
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

    let openingBalance = BigInt(openingBalanceMinor);

    if ((type === "credit_card" || type === "loan") && openingBalance > 0n) {
      openingBalance = -openingBalance;
    }

    const maximumSortOrder = await prisma.account.aggregate({
      _max: { sortOrder: true },
    });

    const account = await prisma.account.create({
      data: {
        name,
        type,
        subtype: subtype ?? null,
        institution: institution ?? null,
        accountNumberLast4: accountNumberLast4 ?? null,
        currency: currencyValue ?? "ZAR",
        openingBalanceMinor: openingBalance,
        openingDate: openingDate ?? null,
        isActive: isActive ?? true,
        includeInNetWorth: includeInNetWorth ?? true,
        isReserved: isReserved ?? false,
        sortOrder: (maximumSortOrder._max.sortOrder ?? 0) + 1,
        notes: notes ?? null,
        metadata: color ? { color } : undefined,
      },
    });

    if (type === "credit_card") {
      await prisma.creditCardDetail.create({
        data: {
          accountId: account.id,
          creditLimitMinor: BigInt(creditLimitMinor ?? 0),
          statementDay: statementDay ?? null,
          paymentDueDay: paymentDueDay ?? null,
        },
      });
    }

    if (
      savingsProductType !== undefined &&
      savingsProductType !== null &&
      (type === "savings" || type === "investment")
    ) {
      await prisma.savingsDetail.create({
        data: {
          accountId: account.id,
          productType: savingsProductType,
          interestRateBps: savingsInterestRateBps ?? null,
        },
      });
    }

    const created = await prisma.account.findUniqueOrThrow({
      where: { id: account.id },
      include: { savingsDetails: true, creditCardDetails: true },
    });
    const balances = await accountBalances([created]);

    return dataResponse(mapAccount(created, balances.get(created.id) ?? 0n), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
