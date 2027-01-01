import { describe, expect, test } from "vitest";
import { payslipDeductions } from "@/lib/finance/payslip-deductions";

describe("payslipDeductions", () => {
  test("lists each deduction with this month's amount, not the balance or year to date", () => {
    const text = [
      "Income | Qty | Current | YTD Amount",
      "Basic Pay | 30,000.00 | 90,000.00",
      "Total Earnings | 30,000.00",
      "Deductions | Balance | Current | YTD Amount",
      "Tax Paid | 5,000.00 | 15,000.00",
      "UIF Employee | 177.12 | 531.36",
      "Staff Loan | 8,000.00 | 1,000.00 | 3,000.00",
      "Retirement Annuity | 2,250.50 | 6,751.50",
      "Total Deductions | 8,427.62",
      "Net Pay | 21,572.38",
      "UIF Employer | 177.12 | 531.36",
    ].join("\n");

    expect(payslipDeductions(text)).toEqual([
      { label: "Tax Paid", amount_minor: 500000 },
      { label: "UIF Employee", amount_minor: 17712 },
      { label: "Staff Loan", amount_minor: 100000 },
      { label: "Retirement Annuity", amount_minor: 225050 },
    ]);
  });

  test("reads rows with a single amount, and skips ones with nothing taken off", () => {
    const text = "Deductions\nPAYE | 5,000.00\nParking | 0.00\nUnion fees | 120.00\nNet Pay | 24,880.00";

    expect(payslipDeductions(text)).toEqual([
      { label: "PAYE", amount_minor: 500000 },
      { label: "Union fees", amount_minor: 12000 },
    ]);
  });

  test("finds nothing when the payslip has no deductions section or text", () => {
    expect(payslipDeductions("PAYE | 5,000.00\nTotal Deductions | 5,000.00")).toEqual([]);
    expect(payslipDeductions(null)).toEqual([]);
  });
});
