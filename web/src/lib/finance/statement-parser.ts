export interface ParsedStatementRow {
  rowNumber: number;
  rawData: Record<string, unknown>;
  parsedDate: Date;
  parsedDescription: string;
  parsedAmountMinor: bigint;
  parsedBalanceMinor: bigint | null;
  parsedReference: string | null;
  status: "ready";
  error: null;
  suggestedType: string;
  direction: "credit" | "debit";
}

export interface ParsedStatement {
  statementFrom: Date | null;
  statementTo: Date | null;
  rows: ParsedStatementRow[];
  metadata: Record<string, unknown>;
  errors: string[];
}

type ColumnName = "date" | "amount" | "debit" | "credit" | "balance" | "description" | "reference";
type Columns = Partial<Record<ColumnName, number>>;

function squish(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [",", ";", "\t", "|"];
  let delimiter = ",";
  let best = 0;

  for (const candidate of candidates) {
    const count = firstLine.split(candidate).length - 1;
    if (count > best) {
      delimiter = candidate;
      best = count;
    }
  }

  return delimiter;
}

function parseDelimited(text: string): string[][] {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (char === delimiter && !quoted) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((columns) => columns.some((column) => column.trim() !== ""));
}

function validDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

function parseDate(value: string): Date | null {
  const raw = squish(value);
  if (raw === "") return null;

  const iso = raw.match(/\b(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmy = raw.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})\b/);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return validDate(year, Number(dmy[2]), Number(dmy[1]));
  }

  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };
  const named = raw.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{2,4})\b/i);
  if (named) {
    const year = named[3].length === 2 ? 2000 + Number(named[3]) : Number(named[3]);
    return validDate(year, months[named[2].toLowerCase()] ?? 0, Number(named[1]));
  }

  const serial = Number(raw);
  if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  }

  return null;
}

function parseMoney(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 100) : null;
  }

  let raw = squish(value);
  if (raw === "") return null;

  let negative = false;
  if (/^\(.*\)$/.test(raw)) {
    negative = true;
    raw = raw.slice(1, -1);
  }
  if (/^-/.test(raw) || /-$/.test(raw)) negative = true;
  if (/CR$/i.test(raw)) negative = false;
  if (/DR$/i.test(raw)) negative = true;

  raw = raw.replace(/[^\d,.-]/g, "").replace(/-/g, "");
  if (raw === "") return null;

  const hasComma = raw.includes(",");
  const hasDot = raw.includes(".");

  if (hasComma && hasDot) {
    const decimal = raw.lastIndexOf(",") > raw.lastIndexOf(".") ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    raw = raw.split(thousands).join("").replace(decimal, ".");
  } else if (hasComma) {
    const parts = raw.split(",");
    raw = parts.length === 2 && parts[1].length <= 2
      ? raw.replace(",", ".")
      : raw.split(",").join("");
  } else {
    const parts = raw.split(".");
    if (parts.length > 2) {
      const fraction = parts.pop() ?? "";
      raw = `${parts.join("")}.${fraction}`;
    }
  }

  const [whole = "0", fraction = ""] = raw.split(".");
  const minor = Number(whole || "0") * 100 + Number((fraction + "00").slice(0, 2));
  if (!Number.isFinite(minor)) return null;

  return negative ? -minor : minor;
}

function explicitSign(value: string): number | null {
  if (/CR/i.test(value)) return 1;
  if (/DR/i.test(value)) return -1;
  const raw = squish(value);
  if (/^\(.*\)$/.test(raw) || /^-/.test(raw) || /-$/.test(raw)) return -1;
  return null;
}

function findHeader(rows: string[][]): { index: number; columns: Columns } | null {
  for (let index = 0; index < Math.min(30, rows.length); index += 1) {
    const columns: Columns = {};

    rows[index].forEach((cell, columnIndex) => {
      const header = squish(cell.toLowerCase());
      if (header === "") return;

      if (header.includes("balance")) columns.balance = columnIndex;
      else if (/\b(debit|money out|withdrawals?|outflow)\b/.test(header)) columns.debit = columnIndex;
      else if (/\b(credit|money in|deposits?|inflow)\b/.test(header)) columns.credit = columnIndex;
      else if (header.includes("date")) columns.date = columnIndex;
      else if (/\b(amount|value)\b/.test(header)) columns.amount = columnIndex;
      else if (/\b(description|details|narrative|particulars|memo|payee|merchant)\b/.test(header)) {
        columns.description = columnIndex;
      } else if (header.includes("reference")) columns.reference = columnIndex;
    });

    if (columns.date !== undefined && (columns.amount !== undefined || columns.debit !== undefined || columns.credit !== undefined)) {
      return { index, columns };
    }
  }

  return null;
}

function suggestType(amountMinor: number, description: string, liability: boolean): string {
  const lower = squish(description).toLowerCase();

  if (amountMinor >= 0 && /\b(interest|dividend|growth|yield)\b/.test(lower)) return "interest";
  if (amountMinor < 0 && /\b(fee|fees|charge|charges|interest|service fee|admin fee|bank charge)\b/.test(lower)) {
    return "fee";
  }
  if (liability && amountMinor > 0) return "transfer";

  const transfer = /\b(transfer(?:red|s)?|to account|from available balance|available balance|re-?routed|between accounts|own account|credit payment|credit card payment|savings?|tax free savings|tfsa|notice account|money market|invest(?:ment|ing)?|retirement|pension|provident|ra\b|capitec bank|bank transfer|eft|payment to account)\b/.test(lower);
  if (transfer || (amountMinor < 0 && lower === "credit")) return "transfer";

  return amountMinor >= 0 ? "income" : "expense";
}

function parseTable(rows: string[][], liability: boolean): ParsedStatement {
  const header = findHeader(rows);

  if (!header) {
    return {
      statementFrom: null,
      statementTo: null,
      rows: [],
      metadata: { parser: "table-v1", warnings: ["Could not find date and amount columns in the file."] },
      errors: ["Could not find date and amount columns in the file."],
    };
  }

  const parsedRows: ParsedStatementRow[] = [];
  let previousBalance: number | null = null;
  let rowNumber = 0;
  const bodyRows = rows.slice(header.index + 1);
  const amountColumn = header.columns.amount;
  // A file that marks money out with a minus sign (Discovery's card export does)
  // means a bare number is money in, such as a refund, so the description is
  // only a clue when every amount in the file is unsigned.
  const signedAmounts = amountColumn !== undefined
    && bodyRows.some((row) => parseDate(row[header.columns.date ?? -1] ?? "") !== null
      && explicitSign(row[amountColumn] ?? "") === -1);

  for (const row of bodyRows) {
    const dateValue = header.columns.date === undefined ? "" : row[header.columns.date] ?? "";
    const parsedDate = parseDate(dateValue);
    if (!parsedDate) continue;

    let description = header.columns.description === undefined
      ? ""
      : squish(row[header.columns.description] ?? "");
    const reference = header.columns.reference === undefined
      ? ""
      : squish(row[header.columns.reference] ?? "");

    if (reference !== "" && !description.toLowerCase().includes(reference.toLowerCase())) {
      description = squish(`${description} ${reference}`);
    }
    if (description === "") description = "Bank transaction";

    let amount = 0;
    let balance: number | null = null;
    let sign: number | null = null;

    if (header.columns.amount !== undefined) {
      const raw = row[header.columns.amount] ?? "";
      amount = parseMoney(raw) ?? 0;
      sign = explicitSign(raw) ?? (signedAmounts && amount !== 0 ? 1 : null);
    } else {
      const debit = Math.abs(parseMoney(header.columns.debit === undefined ? null : row[header.columns.debit]) ?? 0);
      const credit = Math.abs(parseMoney(header.columns.credit === undefined ? null : row[header.columns.credit]) ?? 0);
      amount = credit - debit;
      sign = amount === 0 ? null : amount > 0 ? 1 : -1;
    }

    if (header.columns.balance !== undefined) {
      balance = parseMoney(row[header.columns.balance]);
    }

    if (sign === 1) amount = Math.abs(amount);
    if (sign === -1) amount = -Math.abs(amount);

    if (liability && header.columns.amount !== undefined && sign === null) {
      const debitLike = /\b(fee|fees|charge|charges|interest|purchase|debit)\b/i.test(description);
      const creditLike = !debitLike
        && /\b(payment of|payment received|credit|refund|reversal|reimburse|deposit|re-direct|redirect)\b/i.test(description);
      amount = creditLike ? Math.abs(amount) : -Math.abs(amount);
    }

    if (sign === null && previousBalance !== null && balance !== null) {
      const delta = balance - previousBalance;
      if (Math.abs(Math.abs(delta) - Math.abs(amount)) <= 1) {
        amount = Math.abs(amount) * (liability ? (delta > 0 ? -1 : 1) : delta >= 0 ? 1 : -1);
      }
    }

    if (amount === 0) continue;
    if (balance !== null) previousBalance = balance;

    const amountMinor = BigInt(amount);
    rowNumber += 1;
    parsedRows.push({
      rowNumber,
      rawData: {
        row,
        line: row.join(" | "),
        amount_minor: amount,
        balance_minor: balance,
        suggested_type: suggestType(amount, description, liability),
      },
      parsedDate,
      parsedDescription: description.slice(0, 255),
      parsedAmountMinor: amountMinor,
      parsedBalanceMinor: balance === null ? null : BigInt(balance),
      parsedReference: reference === "" ? null : reference.slice(0, 255),
      status: "ready",
      error: null,
      suggestedType: suggestType(amount, description, liability),
      direction: amount >= 0 ? "credit" : "debit",
    });
  }

  const dates = parsedRows.map((row) => row.parsedDate).sort((a, b) => a.getTime() - b.getTime());
  const warnings = parsedRows.length === 0
    ? ["No transaction rows could be read from this file."]
    : [];

  return {
    statementFrom: dates[0] ?? null,
    statementTo: dates.length === 0 ? null : dates[dates.length - 1],
    rows: parsedRows,
    metadata: {
      parser: "table-v1",
      header_row: header.index + 1,
      rows_scanned: rows.length,
      warnings,
    },
    errors: warnings,
  };
}

export function parseStatementText(text: string, liability = false): ParsedStatement {
  return parseTable(parseDelimited(text.replace(/^\uFEFF/, "")), liability);
}

export function parseStatementBytes(
  bytes: Uint8Array,
  format: string,
  liability = false,
): ParsedStatement {
  if (format === "csv" || format === "txt") {
    return parseStatementText(new TextDecoder("utf-8").decode(bytes), liability);
  }

  const message = format === "pdf"
    ? "PDF statements are not supported here yet. Export a CSV or text statement instead."
    : "Excel statements are not supported here yet. Export a CSV instead.";

  return {
    statementFrom: null,
    statementTo: null,
    rows: [],
    metadata: { parser: "table-v1", warnings: [message] },
    errors: [message],
  };
}
