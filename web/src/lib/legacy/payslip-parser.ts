import { readFile } from "node:fs/promises";
import { resolveStoredPath } from "@/lib/legacy/mutations";


const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export interface ParsedPayslip {
  employer: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  payDate: Date | null;
  grossMinor: number | null;
  netMinor: number | null;
  payeMinor: number | null;
  uifMinor: number | null;
  deductionsMinor: number | null;
  warnings: string[];
  text: string;
  status: "parsed" | "needs_review" | "failed";
}

function emptyParse(warnings: string[]): ParsedPayslip {
  return {
    employer: null,
    periodStart: null,
    periodEnd: null,
    payDate: null,
    grossMinor: null,
    netMinor: null,
    payeMinor: null,
    uifMinor: null,
    deductionsMinor: null,
    warnings,
    text: "",
    status: "failed",
  };
}

function splitTokens(line: string): string[] {
  return line
    .split(/\s*\|\s*|\t+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function parseAmount(token: string): number | null {
  const match = token.match(/-?\d[\d\s,]*(?:\.\d+)?/);

  if (!match) return null;

  const value = Number(match[0].replace(/[\s,]/g, ""));

  if (!Number.isFinite(value)) return null;

  return Math.round(value * 100);
}

function parseDateValue(token: string): Date | null {
  const iso = token.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);

  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, day));
    }
  }

  const textual = token.match(/\b(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})\b/);

  if (textual) {
    const month = MONTHS[textual[2].toLowerCase()];
    const day = Number(textual[1]);
    const year = Number(textual[3]);

    if (month !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month, day));
    }
  }

  return null;
}

function tokenAfterLabel(lines: string[], patterns: RegExp[]): string | null {
  for (const line of lines) {
    const tokens = splitTokens(line);
    const labelIndex = tokens.findIndex((token) => patterns.some((pattern) => pattern.test(token)));

    if (labelIndex < 0) continue;

    const value = tokens.slice(labelIndex + 1).find((token) => !patterns.some((pattern) => pattern.test(token)));

    if (value) return value;
  }

  return null;
}

function amountForLabel(lines: string[], patterns: RegExp[]): number | null {
  for (const line of lines) {
    const tokens = splitTokens(line);
    const labelIndex = tokens.findIndex((token) => patterns.some((pattern) => pattern.test(token)));

    if (labelIndex < 0) continue;

    for (const token of tokens.slice(labelIndex + 1)) {
      const amount = parseAmount(token);

      if (amount !== null) return amount;
    }
  }

  return null;
}

function dateForLabel(lines: string[], patterns: RegExp[]): Date | null {
  for (const line of lines) {
    const tokens = splitTokens(line);
    const labelIndex = tokens.findIndex((token) => patterns.some((pattern) => pattern.test(token)));

    if (labelIndex < 0) continue;

    for (const token of tokens.slice(labelIndex + 1)) {
      const date = parseDateValue(token);

      if (date) return date;
    }
  }

  return null;
}

/**
 * Give pdf.js the browser globals it expects before it is imported.
 *
 * pdf.js borrows DOMMatrix, ImageData and Path2D from @napi-rs/canvas when it runs
 * under Node. That package is an optional dependency of pdfjs-dist and is installed
 * neither here nor on the deployment, and for reading text it is genuinely not needed
 * — pdf.js only warns and carries on, which is why this module imports cleanly in
 * development and in tests.
 *
 * The deployed bundle evaluates the module differently, and there the absent DOMMatrix
 * surfaced as "ReferenceError: DOMMatrix is not defined" while the module was still
 * loading, so every upload reported an unreadable PDF. Defining the globals up front
 * removes the possibility entirely, whatever the bundler does with the module.
 *
 * These are only here so evaluation succeeds. Extracting text never draws anything, so
 * nothing calls into them; rendering a page would need the real implementations.
 */
function installPdfDomGlobals(): void {
  const scope = globalThis as Record<string, unknown>;

  if (typeof scope.DOMMatrix === "undefined") {
    // A plain 2-D affine matrix: [a c e / b d f / 0 0 1].
    scope.DOMMatrix = class DOMMatrixStub {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;

      constructor(init?: number[] | string) {
        if (Array.isArray(init) && init.length >= 6) {
          [this.a, this.b, this.c, this.d, this.e, this.f] = init;
        }
      }

      translate(tx = 0, ty = 0) {
        return this.multiply([1, 0, 0, 1, tx, ty]);
      }

      scale(sx = 1, sy = sx) {
        return this.multiply([sx, 0, 0, sy, 0, 0]);
      }

      multiply(other: number[]) {
        const [a, b, c, d, e, f] = other;
        return new DOMMatrixStub([
          this.a * a + this.c * b,
          this.b * a + this.d * b,
          this.a * c + this.c * d,
          this.b * c + this.d * d,
          this.a * e + this.c * f + this.e,
          this.b * e + this.d * f + this.f,
        ]);
      }
    };
  }

  if (typeof scope.ImageData === "undefined") {
    scope.ImageData = class ImageDataStub {
      data: Uint8ClampedArray;

      constructor(public width = 0, public height = 0) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    };
  }

  if (typeof scope.Path2D === "undefined") {
    scope.Path2D = class Path2DStub {};
  }
}

/**
 * Pull the text out of a PDF, laid out as one line per visual row.
 *
 * Runs pdf.js on this thread; a payslip is one small page and nothing else is
 * competing for the request.
 *
 * The worker module still has to be imported even though no worker thread is started.
 * Under Node, pdf.js disables real workers and runs the worker code in process, but it
 * reaches for that code with `await import("./pdf.worker.mjs")` marked webpackIgnore —
 * a path the bundler is explicitly told not to follow. The deployed function therefore
 * shipped pdf.mjs without pdf.worker.mjs beside it, and every upload failed with
 * "could not read text from this PDF" while working locally, where node_modules sits
 * next to the running process.
 *
 * Importing the worker here by its package path gives the bundler something it can
 * trace, and handing it to pdf.js through globalThis.pdfjsWorker — the hook its
 * own fake-worker loader checks first — stops it taking the untraceable path at all.
 */
async function extractPdfText(bytes: Uint8Array): Promise<string> {
  installPdfDomGlobals();

  const [pdfjs, pdfWorker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ]);

  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= pdfWorker;

  {
    const document = await pdfjs.getDocument({
      data: bytes,
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: true,
    }).promise;

    try {
      const lines: string[] = [];

      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const rows = new Map<number, { x: number; text: string }[]>();

        for (const item of content.items) {
          if (!("str" in item) || !item.str.trim()) continue;

          const y = Math.round(item.transform[5] / 3) * 3;
          const row = rows.get(y) ?? [];

          row.push({ x: item.transform[4], text: item.str.trim() });
          rows.set(y, row);
        }

        for (const [, items] of [...rows.entries()].sort((a, b) => b[0] - a[0])) {
          lines.push(items.sort((a, b) => a.x - b.x).map((item) => item.text).join(" | "));
        }

        page.cleanup();
      }

      return lines.join("\n");
    } finally {
      await document.destroy();
    }
  }
}

export function parsePayslipText(text: string): ParsedPayslip {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const warnings: string[] = [];

  if (lines.length === 0) {
    return emptyParse(["Could not extract text from this PDF."]);
  }

  const employerValue = tokenAfterLabel(lines, [/^Company Name\s*:/i, /^Employer\s*:/i])
    ?? lines.find((line) => /^[A-Z][A-Za-z&' -]{1,40}$/.test(line) && !/Confidential|Income|Deductions|Package/i.test(line))
    ?? null;
  const payDate = dateForLabel(lines, [/^Payment Date/i, /^Pay Date/i]);
  const periodStart = dateForLabel(lines, [/^Period Start Date/i, /^Period From/i]);
  const periodEnd = dateForLabel(lines, [/^Period End Date/i, /^Period To/i]) ?? payDate;
  const grossMinor = amountForLabel(lines, [/^Total Earnings\b/i, /^Gross Pay\b/i, /^Basic Pay\b/i]);
  const netMinor = amountForLabel(lines, [/^Net Pay\b/i, /^Net Salary\b/i]);
  const payeMinor = amountForLabel(lines, [/^Tax Paid\b/i, /^PAYE\b/i, /^Income Tax\b/i]);
  const uifMinor = amountForLabel(lines, [/^UIF Employee\b/i, /^Employee UIF\b/i, /^UIF Contribution\b/i]);
  const deductionsMinor = amountForLabel(lines, [/^Total Deductions\b/i]);

  if (!employerValue) warnings.push("Could not find employer.");
  if (!payDate) warnings.push("Could not find payment date.");
  if (grossMinor === null) warnings.push("Could not find gross pay.");
  if (netMinor === null) warnings.push("Could not find net pay.");
  if (payeMinor === null) warnings.push("Could not find PAYE.");
  if (uifMinor === null) warnings.push("Could not find UIF.");
  if (deductionsMinor === null) warnings.push("Could not find total deductions.");

  const usable = netMinor !== null && payDate !== null;
  const complete = usable && employerValue !== null && grossMinor !== null && payeMinor !== null
    && uifMinor !== null && deductionsMinor !== null;

  return {
    employer: employerValue,
    periodStart,
    periodEnd,
    payDate,
    grossMinor,
    netMinor,
    payeMinor,
    uifMinor,
    deductionsMinor,
    warnings,
    text: text.slice(0, 20000),
    status: usable ? (complete ? "parsed" : "needs_review") : "failed",
  };
}

export async function parsePayslipBytes(bytes: Uint8Array): Promise<ParsedPayslip> {
  return parsePayslipText(await extractPdfText(bytes));
}

export async function parseStoredPayslip(storedPath: string): Promise<ParsedPayslip> {
  const bytes = await readFile(resolveStoredPath(storedPath));
  return parsePayslipBytes(new Uint8Array(bytes));
}

export function payslipDataFromParse(parsed: ParsedPayslip) {
  return {
    employer: parsed.employer,
    periodStart: parsed.periodStart,
    periodEnd: parsed.periodEnd,
    payDate: parsed.payDate,
    grossMinor: parsed.grossMinor === null ? null : BigInt(parsed.grossMinor),
    netMinor: parsed.netMinor === null ? null : BigInt(parsed.netMinor),
    payeMinor: parsed.payeMinor === null ? null : BigInt(parsed.payeMinor),
    uifMinor: parsed.uifMinor === null ? null : BigInt(parsed.uifMinor),
    deductionsMinor: parsed.deductionsMinor === null ? null : BigInt(parsed.deductionsMinor),
    extractedText: parsed.text || null,
    parseStatus: parsed.status,
    metadata: { warnings: parsed.warnings },
  };
}

export function failedPayslipParse(message: string): ParsedPayslip {
  return emptyParse([message]);
}
