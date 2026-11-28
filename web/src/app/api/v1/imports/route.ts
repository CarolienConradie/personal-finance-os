import { connection, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { dateKey } from "@/lib/dates";
import { suggestCategories } from "@/lib/legacy/category-suggester";
import {
  ensureAccountExists,
  handle,
  json,
  requiredInt,
  ValidationError,
} from "@/lib/legacy/http";
import { dedupeHash, duplicateKey, exactKey, writePrivateFile } from "@/lib/legacy/mutations";
import { parseStatementBytes } from "@/lib/legacy/statement-parser";
import { serializeImportBatch } from "@/lib/legacy/serialize";
import {
  mapImportBatch,
  paginationLinks,
  paginationMeta,
} from "@/lib/legacy/serializers";

const allowedExtensions = ["pdf", "csv", "txt", "xlsx", "xls"];

function formatFor(filename: string): string {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";

  if (extension === "xlsx" || extension === "xls" || extension === "csv" || extension === "txt") {
    return extension;
  }

  return "pdf";
}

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

    if (!allowedExtensions.includes(extension)) {
      throw new ValidationError("The file must be a pdf, csv, txt, xlsx or xls file.");
    }

    if (file.size > 20480 * 1024) {
      throw new ValidationError("The file may not be greater than 20480 kilobytes.");
    }

    const accountId = requiredInt(form.get("account_id"), "account_id");
    await ensureAccountExists(accountId);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = formatFor(file.name);
    const storedPath = await writePrivateFile("imports", file.name, bytes);
    const [account, knownTransactions, knownRows] = await Promise.all([
      prisma.account.findUnique({
        where: { id: accountId },
        select: { type: true },
      }),
      prisma.transaction.findMany({
        where: { accountId, deletedAt: null },
        select: { occurredOn: true, amountMinor: true, description: true, dedupeHash: true },
      }),
      prisma.importRow.findMany({
        where: {
          batch: {
            accountId,
            status: { in: ["review", "imported"] },
          },
        },
        select: {
          parsedDate: true,
          parsedAmountMinor: true,
          parsedDescription: true,
          rawData: true,
        },
      }),
    ]);
    const parsed = parseStatementBytes(bytes, format, account?.type === "credit_card");

    const knownHashes = new Set(knownTransactions.map((item) => item.dedupeHash).filter((item): item is string => item !== null));
    const knownExact = new Set(
      knownTransactions.map((item) => exactKey(
        dateKey(item.occurredOn),
        Number(item.amountMinor),
        item.description,
      )),
    );
    const knownCanonical = new Set(
      knownTransactions.map((item) => duplicateKey(
        dateKey(item.occurredOn),
        Number(item.amountMinor),
        item.description,
      )),
    );
    const seen = new Set<string>();
    let duplicates = 0;

    for (const row of knownRows) {
      if (row.parsedDate === null) continue;
      const key = dateKey(row.parsedDate);
      const amount = Number(row.parsedAmountMinor ?? 0n);
      const description = row.parsedDescription ?? "";
      const stored = typeof row.rawData === "object" && row.rawData !== null && !Array.isArray(row.rawData)
        ? row.rawData as Record<string, unknown>
        : {};
      const hash = typeof stored.dedupe_hash === "string"
        ? stored.dedupe_hash
        : dedupeHash(accountId, key, amount, description);
      knownHashes.add(hash);
      knownExact.add(exactKey(key, amount, description));
      knownCanonical.add(duplicateKey(key, amount, description));
    }

    const suggestedCategoryIds = await suggestCategories(
      parsed.rows.map((row) => ({
        description: row.parsedDescription,
        originalDescription: typeof row.rawData.line === "string" ? row.rawData.line : null,
        type: row.suggestedType,
        accountId,
      })),
    );
    const rowData = parsed.rows.map((row, index) => {
      const occurredOn = dateKey(row.parsedDate);
      const amount = Number(row.parsedAmountMinor);
      const description = row.parsedDescription;
      const hash = dedupeHash(accountId, occurredOn, amount, description);
      const exact = exactKey(occurredOn, amount, description);
      const canonical = duplicateKey(occurredOn, amount, description);
      const duplicate = seen.has(hash)
        || knownHashes.has(hash)
        || knownExact.has(exact)
        || knownCanonical.has(canonical);

      seen.add(hash);
      knownCanonical.add(canonical);
      if (duplicate) duplicates += 1;

      return {
        rowNumber: row.rowNumber,
        rawData: {
          ...row.rawData,
          dedupe_hash: hash,
          suggested_type: row.suggestedType,
          suggested_category_id: suggestedCategoryIds[index] ?? null,
        },
        parsedDate: row.parsedDate,
        parsedDescription: row.parsedDescription,
        parsedAmountMinor: row.parsedAmountMinor,
        parsedBalanceMinor: row.parsedBalanceMinor,
        parsedReference: row.parsedReference,
        status: duplicate ? "duplicate" : "ready",
        error: duplicate
          ? "This looks like a duplicate of a transaction already in your ledger or another statement."
          : null,
        createdAt: new Date(),
      };
    });

    const warnings = Array.isArray(parsed.metadata.warnings)
      ? parsed.metadata.warnings
      : [];
    const metadata = {
      ...parsed.metadata,
      warnings,
      duplicates_detected: duplicates,
    };

    const batch = await prisma.importBatch.create({
      data: {
        accountId,
        originalFilename: file.name,
        storedPath,
        mimeType: file.type || null,
        sizeBytes: BigInt(bytes.length),
        format,
        parser: typeof parsed.metadata.parser === "string" ? parsed.metadata.parser : null,
        status: rowData.length > 0 ? "review" : "failed",
        statementFrom: parsed.statementFrom,
        statementTo: parsed.statementTo,
        rowsTotal: rowData.length,
        duplicatesDetected: duplicates,
        errorCount: parsed.errors.length,
        errors: parsed.errors.length > 0 ? parsed.errors : undefined,
        metadata,
        createdAt: new Date(),
        rows: { create: rowData },
      },
      include: {
        account: true,
        rows: { orderBy: { id: "asc" } },
      },
    });

    return json({ data: serializeImportBatch(batch) }, 201);
  });
}

export async function GET(request: NextRequest) {
  await connection();

  const searchParams = request.nextUrl.searchParams;
  const perPageParam = searchParams.get("per_page");
  const requestedPerPage =
    perPageParam === null ? 20 : Number.parseInt(perPageParam, 10);
  const perPage = Math.min(
    50,
    Math.max(10, Number.isNaN(requestedPerPage) ? 0 : requestedPerPage),
  );
  const requestedPage = Number.parseInt(searchParams.get("page") ?? "", 10);
  const currentPage = Number.isNaN(requestedPage) || requestedPage < 1 ? 1 : requestedPage;

  const [batches, total] = await Promise.all([
    prisma.importBatch.findMany({
      include: {
        account: true,
        _count: { select: { rows: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (currentPage - 1) * perPage,
      take: perPage,
    }),
    prisma.importBatch.count(),
  ]);

  const data = batches.map(mapImportBatch);
  const meta = paginationMeta(total, perPage, currentPage, data.length);
  const links = paginationLinks(request.url, currentPage, meta.last_page);

  return NextResponse.json({ data, links, meta });
}
