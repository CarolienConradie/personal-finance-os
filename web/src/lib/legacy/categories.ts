import { prisma } from "@/lib/db";
import type {
  Category,
  MerchantPaginationMeta,
  UncategorisedMerchant,
} from "@/lib/legacy/api";
import { normaliseMerchant, paginate, toDateString, toMoney } from "@/lib/legacy/shared";

interface CategoryRecord {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  type: string;
  icon: string | null;
  color: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
}

function mapCategory(record: CategoryRecord, children?: Category[]): Category {
  const category: Category = {
    id: record.id,
    parent_id: record.parentId,
    name: record.name,
    slug: record.slug,
    type: record.type,
    icon: record.icon ?? "",
    color: record.color ?? "",
    is_system: record.isSystem,
    is_active: record.isActive,
    sort_order: record.sortOrder,
  };

  if (children !== undefined) {
    category.children = children;
  }

  return category;
}

export async function getLegacyCategories(): Promise<Category[]> {
  const categories = await prisma.category.findMany({
    where: { parentId: null },
    include: {
      children: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  return categories.map((category) =>
    mapCategory(
      category,
      category.children.map((child) => mapCategory(child)),
    ),
  );
}

const reviewCategorySlugs = ["financial.other", "housing.rates"];

interface MerchantGroup {
  key: string;
  sample: string;
  count: number;
  totalMinor: bigint;
  lastDate: string;
  dismissed: boolean;
}

export async function getUncategorisedMerchants(
  requestedPerPage: number,
  requestedPage: number,
  status: string | null,
): Promise<{ data: UncategorisedMerchant[]; meta: MerchantPaginationMeta }> {
  const [transactions, dismissedRows] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        deletedAt: null,
        status: "posted",
        excludeFromReports: false,
        type: { in: ["expense", "fee"] },
        OR: [
          { categoryId: null },
          {
            category: {
              is: {
                type: "expense",
                slug: { in: reviewCategorySlugs },
              },
            },
          },
        ],
      },
      select: {
        occurredOn: true,
        description: true,
        originalDescription: true,
        amountMinor: true,
      },
      orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
    }),
    prisma.dismissedMerchant.findMany({ orderBy: { pattern: "asc" } }),
  ]);

  const dismissedPatterns = new Set(dismissedRows.map((row) => row.pattern));
  const seen = new Set<string>();
  const groups = new Map<string, MerchantGroup>();

  for (const transaction of transactions) {
    const key = normaliseMerchant(transaction.originalDescription ?? transaction.description);
    if (key === "") continue;

    const date = toDateString(transaction.occurredOn);
    const amount = transaction.amountMinor < 0n ? -transaction.amountMinor : transaction.amountMinor;
    const dedupe = `${date}|${key}|${amount}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    const group = groups.get(key) ?? {
      key,
      sample: transaction.description,
      count: 0,
      totalMinor: 0n,
      lastDate: date,
      dismissed: dismissedPatterns.has(key),
    };

    group.count += 1;
    group.totalMinor += amount;
    if (date > group.lastDate) group.lastDate = date;
    groups.set(key, group);
  }

  const all = [...groups.values()];
  const activeTotal = all.filter((group) => !group.dismissed).length;
  const dismissedTotal = all.filter((group) => group.dismissed).length;

  all.sort((a, b) => Number(b.totalMinor - a.totalMinor));
  all.sort((a, b) => Number(a.dismissed) - Number(b.dismissed));

  const filtered = status === "active"
    ? all.filter((group) => !group.dismissed)
    : status === "dismissed"
      ? all.filter((group) => group.dismissed)
      : all;

  const page = paginate(filtered.length, requestedPerPage, requestedPage);
  const data = filtered.slice(page.offset, page.offset + page.perPage).map((group) => ({
    key: group.key,
    sample: group.sample,
    count: group.count,
    total_minor: toMoney(group.totalMinor),
    last_date: group.lastDate,
    dismissed: group.dismissed,
  }));

  return {
    data,
    meta: {
      total: filtered.length,
      active_total: activeTotal,
      dismissed_total: dismissedTotal,
      per_page: page.perPage,
      current_page: page.currentPage,
      last_page: page.lastPage,
    },
  };
}
