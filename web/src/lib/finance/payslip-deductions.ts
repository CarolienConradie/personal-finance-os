import type { PayslipDeduction } from "@/lib/finance/api";

export function splitTokens(line: string): string[] {
  return line
    .split(/\s*\|\s*|\t+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

export function parseAmount(token: string): number | null {
  const match = token.match(/-?\d[\d\s,]*(?:\.\d+)?/);

  if (!match) return null;

  const value = Number(match[0].replace(/[\s,]/g, ""));

  if (!Number.isFinite(value)) return null;

  return Math.round(value * 100);
}

/**
 * Every line between a payslip's "Deductions" heading and its "Total Deductions", with
 * the amount taken off this month.
 *
 * The heading names the columns, and a balance or year to date often sits beside the
 * month's own amount. A row leaves out the ones it has no figure for (only a loan has a
 * balance), so the month's amount is found by counting back from the end of the row.
 */
export function payslipDeductions(text: string | null): PayslipDeduction[] {
  const deductions: PayslipDeduction[] = [];
  let columnsAfterCurrent: number | null = null;

  for (const line of (text ?? "").split(/\r?\n/)) {
    const [label, ...cells] = splitTokens(line);
    if (!label) continue;

    if (columnsAfterCurrent === null) {
      if (/^(employee )?deductions\b/i.test(label)) {
        const current = cells.findIndex((cell) => /^(current|amount|this (month|period))\b/i.test(cell));
        columnsAfterCurrent = current < 0 ? 0 : cells.length - 1 - current;
      }
      continue;
    }

    if (/^(total deductions|net (pay|salary))\b/i.test(label)) break;

    const amounts = cells.map(parseAmount).filter((amount) => amount !== null);
    const amount = amounts[Math.max(0, amounts.length - 1 - columnsAfterCurrent)];
    if (amount) deductions.push({ label, amount_minor: amount });
  }

  return deductions;
}
