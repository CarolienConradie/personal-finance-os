import { fromDateKey, startOfDay } from "@/lib/dates";

export class InputError extends Error {
  status: number;

  constructor(message: string, status = 422) {
    super(message);
    this.name = "InputError";
    this.status = status;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function has(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

export async function readObject(request: Request): Promise<Record<string, unknown>> {
  let value: unknown;

  try {
    value = await request.json();
  } catch {
    throw new InputError("Invalid JSON body.", 400);
  }

  if (!isRecord(value)) {
    throw new InputError("Invalid JSON body.", 400);
  }

  return value;
}

export function textResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function dataResponse(data: unknown, status = 200): Response {
  return Response.json({ data }, { status });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof InputError) {
    return textResponse(error.message, error.status);
  }

  return textResponse("Something went wrong.", 500);
}

interface StringOptions {
  max?: number;
  nullable?: boolean;
  required?: boolean;
}

export function parseString(
  value: unknown,
  field: string,
  options: StringOptions = {},
): string | null | undefined {
  if (value === undefined) {
    if (options.required) throw new InputError(`The ${field} field is required.`);
    return undefined;
  }

  if (value === null) {
    if (options.nullable) return null;
    throw new InputError(`The ${field} field is required.`);
  }

  if (typeof value !== "string") {
    throw new InputError(`The ${field} field must be a string.`);
  }

  if (options.required && value.length === 0) {
    throw new InputError(`The ${field} field is required.`);
  }

  if (options.max !== undefined && value.length > options.max) {
    throw new InputError(`The ${field} field must not be greater than ${options.max} characters.`);
  }

  return value;
}

interface IntegerOptions {
  min?: number;
  max?: number;
  nullable?: boolean;
  required?: boolean;
  nonZero?: boolean;
}

export function parseInteger(
  value: unknown,
  field: string,
  options: IntegerOptions = {},
): number | null | undefined {
  if (value === undefined) {
    if (options.required) throw new InputError(`The ${field} field is required.`);
    return undefined;
  }

  if (value === null) {
    if (options.nullable) return null;
    throw new InputError(`The ${field} field must be an integer.`);
  }

  let parsed: number;

  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && /^-?\d+$/.test(value)) {
    parsed = Number(value);
  } else {
    throw new InputError(`The ${field} field must be an integer.`);
  }

  if (!Number.isInteger(parsed)) {
    throw new InputError(`The ${field} field must be an integer.`);
  }

  if (options.nonZero && parsed === 0) {
    throw new InputError(`The ${field} field must not be zero.`);
  }

  if (options.min !== undefined && parsed < options.min) {
    throw new InputError(`The ${field} field must be at least ${options.min}.`);
  }

  if (options.max !== undefined && parsed > options.max) {
    throw new InputError(`The ${field} field must not be greater than ${options.max}.`);
  }

  return parsed;
}

export function parseBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  throw new InputError(`The ${field} field must be true or false.`);
}

interface DateOptions {
  nullable?: boolean;
  required?: boolean;
}

export function parseDate(
  value: unknown,
  field: string,
  options: DateOptions = {},
): Date | null | undefined {
  if (value === undefined) {
    if (options.required) throw new InputError(`The ${field} field is required.`);
    return undefined;
  }

  if (value === null) {
    if (options.nullable) return null;
    throw new InputError(`The ${field} field must be a valid date.`);
  }

  if (typeof value !== "string" || value.length === 0) {
    throw new InputError(`The ${field} field must be a valid date.`);
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = fromDateKey(value.slice(0, 10));
    if (Number.isNaN(date.getTime())) {
      throw new InputError(`The ${field} field must be a valid date.`);
    }
    return date;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new InputError(`The ${field} field must be a valid date.`);
  }

  return startOfDay(parsed);
}

export function decodePathSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function nextMonthlyDate(day: number): Date {
  const today = startOfDay(new Date());
  const forMonth = (year: number, month: number): Date => {
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day, lastDay)));
  };

  let candidate = forMonth(today.getUTCFullYear(), today.getUTCMonth());

  if (candidate <= today) {
    candidate = forMonth(today.getUTCFullYear(), today.getUTCMonth() + 1);
  }

  return candidate;
}
