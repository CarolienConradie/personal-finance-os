import "server-only";
import { prisma } from "@/lib/db";
import { fromDateKey, startOfDay } from "@/lib/dates";

export class ValidationError extends Error {
  status: number;

  constructor(message: string, status = 422) {
    super(message);
    this.name = "ValidationError";
    this.status = status;
  }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function failure(message: string, status = 422): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ValidationError) {
      return failure(error.message, error.status);
    }

    throw error;
  }
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    throw new ValidationError("Invalid JSON payload.", 400);
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Invalid JSON payload.", 400);
  }

  return body as Record<string, unknown>;
}

export function hasKey(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function toInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }

  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    return Number(value);
  }

  return null;
}

export function requiredString(value: unknown, field: string, max?: number): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ValidationError(`The ${field} field is required.`);
  }

  if (max !== undefined && value.length > max) {
    throw new ValidationError(`The ${field} field may not be greater than ${max} characters.`);
  }

  return value;
}

export function nullableString(
  value: unknown,
  field: string,
  max?: number,
): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  if (typeof value !== "string") {
    throw new ValidationError(`The ${field} field must be a string.`);
  }

  if (max !== undefined && value.length > max) {
    throw new ValidationError(`The ${field} field may not be greater than ${max} characters.`);
  }

  return value;
}

export function requiredInt(
  value: unknown,
  field: string,
  min?: number,
  max?: number,
): number {
  const parsed = toInteger(value);

  if (parsed === null) {
    throw new ValidationError(`The ${field} field must be an integer.`);
  }

  if (min !== undefined && parsed < min) {
    throw new ValidationError(`The ${field} field must be at least ${min}.`);
  }

  if (max !== undefined && parsed > max) {
    throw new ValidationError(`The ${field} field may not be greater than ${max}.`);
  }

  return parsed;
}

export function nullableInt(
  value: unknown,
  field: string,
  min?: number,
  max?: number,
): number | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  return requiredInt(value, field, min, max);
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === true || value === 1 || value === "1") {
    return true;
  }

  if (value === false || value === 0 || value === "0") {
    return false;
  }

  throw new ValidationError(`The ${field} field must be true or false.`);
}

export function optionalEnum<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }

  throw new ValidationError(`The selected ${field} is invalid.`);
}

export function requiredStringArray(
  value: unknown,
  field: string,
  maxItemLength?: number,
): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`The ${field} field must be an array.`);
  }

  return value.map((item, index) => {
    if (typeof item !== "string") {
      throw new ValidationError(`The ${field}.${index} field must be a string.`);
    }

    if (maxItemLength !== undefined && item.length > maxItemLength) {
      throw new ValidationError(
        `The ${field}.${index} field may not be greater than ${maxItemLength} characters.`,
      );
    }

    return item;
  });
}

export function parseDateValue(value: unknown): Date | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  if (trimmed === "") {
    return null;
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);

  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));

    if (
      parsed.getUTCFullYear() !== year
      || parsed.getUTCMonth() !== month - 1
      || parsed.getUTCDate() !== day
    ) {
      return null;
    }

    return fromDateKey(trimmed);
  }

  const parsed = new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return startOfDay(parsed);
}

export function requiredDate(value: unknown, field: string): Date {
  const parsed = parseDateValue(value);

  if (parsed === null) {
    throw new ValidationError(`The ${field} field must be a valid date.`);
  }

  return parsed;
}

export function nullableDate(
  value: unknown,
  field: string,
): Date | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  return requiredDate(value, field);
}

export async function ensureAccountExists(id: number | null | undefined): Promise<void> {
  if (id === null || id === undefined) {
    return;
  }

  const count = await prisma.account.count({ where: { id } });

  if (count === 0) {
    throw new ValidationError("The selected account is invalid.");
  }
}

export async function ensureCategoryExists(id: number | null | undefined): Promise<void> {
  if (id === null || id === undefined) {
    return;
  }

  const count = await prisma.category.count({ where: { id } });

  if (count === 0) {
    throw new ValidationError("The selected category is invalid.");
  }
}
