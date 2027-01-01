import { connection, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { startOfDay } from "@/lib/dates";
import type { Payslip, PayslipData } from "@/lib/finance/api";
import { handle, json, ValidationError } from "@/lib/finance/http";
import { writePrivateFile } from "@/lib/finance/mutations";
import {
  failedPayslipParse,
  parsePayslipBytes,
  payslipDataFromParse,
} from "@/lib/finance/payslip-parser";
import { serializePayslip } from "@/lib/finance/serialize";
import {
  jsonObject,
  stringArray,
  toDateString,
  toIsoString,
  toMoney,
  toMoneyOrNull,
} from "@/lib/finance/serializers";
import { payslipDeductions } from "@/lib/finance/payslip-deductions";

export async function POST(request: Request) {
  return handle(async () => {
    await connection();
    let form: FormData;

    try {
      form = await request.formData();
    } catch {
      throw new ValidationError("Invalid form payload.", 400);
    }

    const file = form.get("file");

    if (!(file instanceof File)) {
      throw new ValidationError("The file field is required.");
    }

    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

    if (extension !== "pdf" && file.type !== "application/pdf") {
      throw new ValidationError("The file must be a pdf file.");
    }

    if (file.size > 10240 * 1024) {
      throw new ValidationError("The file may not be greater than 10240 kilobytes.");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const storedPath = await writePrivateFile("payslips", file.name, bytes);
    let parsed;

    try {
      parsed = await parsePayslipBytes(bytes);
    } catch (error) {
      console.error("Payslip parse failed", { filename: file.name, error });
      parsed = failedPayslipParse("Could not read text from this PDF. Check the file and try again.");
    }

    const payslip = await prisma.payslip.create({
      data: {
        originalFilename: file.name,
        storedPath,
        mimeType: file.type || null,
        sizeBytes: BigInt(bytes.length),
        ...payslipDataFromParse(parsed),
        createdAt: new Date(),
      },
      include: { incomeSource: true },
    });

    return json({ data: serializePayslip(payslip) }, 201);
  });
}

export async function GET() {
  await connection();

  const today = startOfDay(new Date());

  const [payslips, rule] = await Promise.all([
    prisma.payslip.findMany({
      include: { incomeSource: true },
      orderBy: [{ payDate: "desc" }, { id: "desc" }],
    }),
    prisma.taxYearRule.findFirst({
      where: { startsOn: { lte: today }, endsOn: { gte: today } },
    }),
  ]);

  const data: Payslip[] = payslips.map((payslip) => {
    const metadata = jsonObject(payslip.metadata);

    return {
      id: payslip.id,
      original_filename: payslip.originalFilename,
      mime_type: payslip.mimeType,
      size_bytes: toMoney(payslip.sizeBytes),
      employer: payslip.employer,
      period_start: toDateString(payslip.periodStart),
      period_end: toDateString(payslip.periodEnd),
      pay_date: toDateString(payslip.payDate),
      gross_minor: toMoneyOrNull(payslip.grossMinor),
      net_minor: toMoneyOrNull(payslip.netMinor),
      paye_minor: toMoneyOrNull(payslip.payeMinor),
      uif_minor: toMoneyOrNull(payslip.uifMinor),
      deductions_minor: toMoneyOrNull(payslip.deductionsMinor),
      deductions: payslipDeductions(payslip.extractedText),
      parse_status: payslip.parseStatus,
      warnings: stringArray(metadata.warnings),
      text_preview: payslip.extractedText ? payslip.extractedText.slice(0, 1200) : null,
      income_source_id: payslip.incomeSourceId,
      income_source: payslip.incomeSource
        ? {
            id: payslip.incomeSource.id,
            name: payslip.incomeSource.name,
            net_amount_minor: toMoney(payslip.incomeSource.netAmountMinor),
          }
        : null,
      created_at: toIsoString(payslip.createdAt),
    };
  });

  const inTaxYear = rule
    ? payslips.filter(
        (payslip) =>
          payslip.payDate !== null &&
          payslip.payDate >= rule.startsOn &&
          payslip.payDate <= rule.endsOn,
      )
    : [];

  const latest = payslips[0];

  const summary: PayslipData["summary"] = {
    count: data.length,
    latest_net_minor: latest ? toMoneyOrNull(latest.netMinor) : null,
    latest_gross_minor: latest ? toMoneyOrNull(latest.grossMinor) : null,
    latest_pay_date: latest ? toDateString(latest.payDate) : null,
    tax_year_net_minor: inTaxYear.reduce(
      (total, payslip) => total + toMoney(payslip.netMinor),
      0,
    ),
    tax_year_paye_minor: inTaxYear.reduce(
      (total, payslip) => total + toMoney(payslip.payeMinor),
      0,
    ),
    tax_year_uif_minor: inTaxYear.reduce(
      (total, payslip) => total + toMoney(payslip.uifMinor),
      0,
    ),
    tax_year_label: rule?.label ?? null,
  };

  const result: PayslipData = { payslips: data, summary };

  return NextResponse.json({ data: result });
}
