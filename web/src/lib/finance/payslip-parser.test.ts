import { describe, expect, test } from "vitest";
import { parsePayslipBytes } from "@/lib/finance/payslip-parser";

/**
 * A one-page PDF with a real text layer, built by hand so the test owns its fixture
 * and nobody's actual payslip is committed to the repo.
 *
 * Each row is a list of columns placed at its own x position, because that is how a
 * payslip is laid out and how the extractor tells a label apart from its amount.
 */
function buildPayslipPdf(rows: string[][]): Uint8Array {
  const escape = (value: string) => value.replace(/([\\()])/g, "\\$1");
  const columnX = [40, 260, 400];

  const content = [
    "BT",
    "/F1 10 Tf",
    ...rows.flatMap((columns, rowIndex) =>
      columns.map(
        (cell, columnIndex) =>
          `1 0 0 1 ${columnX[columnIndex] ?? 500} ${760 - rowIndex * 16} Tm (${escape(cell)}) Tj`,
      ),
    ),
    "ET",
  ].join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];

  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const startxref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

describe("parsePayslipBytes", () => {
  // Guards the production failure where pdf.worker.mjs was located through a path built
  // at runtime, which the bundler could not trace: the worker was missing from the
  // deployed function, so every upload reported an unreadable PDF while local uploads
  // worked fine.
  test("reads a payslip's text layer and pulls out the figures", async () => {
    const parsed = await parsePayslipBytes(
      buildPayslipPdf([
        ["Acme Pay Co"],
        ["Period Start Date :", "01 Oct 2026"],
        ["Payment Date :", "23 Oct 2026"],
        ["Total Earnings", "36,250.00"],
        ["PAYE", "6,912.50"],
        ["UIF Employee", "177.12"],
        ["Total Deductions", "8,940.62"],
        ["Net Pay", "27,309.38"],
      ]),
    );

    expect(parsed.status).toBe("parsed");
    expect(parsed.warnings).toEqual([]);
    expect(parsed.grossMinor).toBe(3625000);
    expect(parsed.netMinor).toBe(2730938);
    expect(parsed.payeMinor).toBe(691250);
    expect(parsed.uifMinor).toBe(17712);
    expect(parsed.deductionsMinor).toBe(894062);
    expect(parsed.payDate?.toISOString().slice(0, 10)).toBe("2026-10-23");
  });

  test("rejects a file that is not a readable PDF", async () => {
    await expect(parsePayslipBytes(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});
