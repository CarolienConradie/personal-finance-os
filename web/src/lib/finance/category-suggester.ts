import { prisma } from "@/lib/db";
import { normaliseMerchant } from "@/lib/finance/shared";

export interface CategorySuggestionInput {
  description: string;
  originalDescription?: string | null;
  type: string;
  accountId: number | null;
}

interface CategoryRecord {
  id: number;
  slug: string;
  type: string;
}

interface RuleRecord {
  id: number;
  pattern: string;
  matchType: string;
  categoryId: number;
  accountId: number | null;
  priority: number;
}

const keywordPatterns: Array<[string, RegExp]> = [
  ["income.salary", /\b(?:salary|salaris|payroll|wages|employer|monthly pay|income payment)\b/i],
  ["income.freelance", /\b(?:freelance|consulting|client payment|invoice|contract work)\b/i],
  ["income.bonus", /\b(?:bonus|13th cheque|performance bonus)\b/i],
  ["income.interest", /\b(?:interest|dividend|yield|growth|interest earned|interest boost)\b/i],
  ["income.other", /\b(?:refund|reversal|cash deposit|present|gift|received)\b/i],
  ["housing.apartment", /\b(?:bond repayment|home loan|mortgage|apartment repayment|flat repayment)\b/i],
  ["housing.levies", /\b(?:levy|levies|body corporate|hoa)\b/i],
  ["housing.rates", /\b(?:municipal|rates|city of)\b/i],
  ["housing.electricity", /\b(?:eskom|electricity|prepaid electricity|power)\b/i],
  ["housing.water", /\b(?:water|sewer)\b/i],
  ["housing.internet", /\b(?:fibre|fiber|internet|isp|vumatel|openserve|afrihost|webafrica|rain|zoom fibre|octotel|frogfoot)\b/i],
  ["housing.phone", /\b(?:vodacom|mtn|telkom|cell c|cellc|airtime|data bundle|\d+(?:\.\d+)?\s?gb|talk)\b/i],
  ["housing.maintenance", /\b(?:plumber|electrician|maintenance|repair|handyman)\b/i],
  ["lifestyle.gym", /\b(?:virgin\s+act(?:ive)?\d*|planet fitness|gym|fitness|crossfit)\b/i],
  ["lifestyle.bouldering", /\b(?:bouldering|climbing|city rock|hangar)\b/i],
  ["lifestyle.dance", /\b(?:dance|ballet)\b/i],
  ["living.groceries", /\b(?:woolworths|checkers|shoprite|pick n pay|picknpay|(?:super)?spar|food lover|makro|grocery|groceries|ok foods|usave|aldi|fruit|veg)\b/i],
  ["living.car_maintenance", /\b(?:car service|vehicle service|car repair|vehicle repair|mechanic|panel beater|tyre|tire|wheel alignment|car wash|vehicle licence|licence renewal)\b/i],
  ["living.car_payment", /\b(?:car payment|car instalment|vehicle instalment|car finance|vehicle finance|motor finance)\b/i],
  ["living.fuel", /\b(?:fuel|petrol|diesel|engen|shell|bp|sasol|total|caltex|astron)\b/i],
  ["living.medical", /\b(?:discovery health|medical|pharmacy|clicks|dis-chem|dischem|hospital|doctor|dentist|optometrist|mediclinic|netcare|life healthcare)\b/i],
  ["living.insurance", /\b(?:insurance|outsurance|santam|old mutual|sanlam|momentum|discovery insure|budget insurance|miway|hollard|king price|1life)\b/i],
  ["living.transport", /\b(?:uber|bolt|gautrain|train|bus|myciti|taxi|parking|e-toll|etoll|toll)\b/i],
  ["living.personal_care", /\b(?:salon|haircut|barber|spa|beauty|skincare|soap|shampoo)\b/i],
  ["lifestyle.restaurants", /\b(?:restaurant|cafe|coffee|starbucks|seattle|mugg|bootlegger|nandos|kfc|mcdonald|burger|pizza|uber eats|mr d|deliveroo|delivast|delivery|spur|steers|wimpy|vida|kauai|brewery|taproom|bugatti|bucca)\b/i],
  ["lifestyle.studies_coding", /\b(?:stud(?:y|ies|ying)|student|course|courses|udemy|coursera|khan academy|skillshare|pluralsight|codecademy|github|gitlab|copilot|chatgpt|openai|cursor|coding|programming|bootcamp|tutorial|textbook|book|books)\b/i],
  ["lifestyle.entertainment", /\b(?:netflix|showmax|spotify\w*|youtube|apple music|dstv|ster-kinekor|nu metro|cinema|steam|playstation|xbox|entertainment|premium)\b/i],
  ["lifestyle.shopping", /\b(?:takealot|amazon|superbalist|mr price|sportscene|cape union|truworths|edgars|foschini|zando|shein|temu|shopping|mall|game|incredible connection)\b/i],
  ["lifestyle.beauty", /\b(?:sephora|the body shop|beauty|skincare)\b/i],
  ["lifestyle.travel", /\b(?:flight|airline|airbnb|booking\.com|travel|accommodation|hotel|flysafair|kulula|british airways|emirates|qatar)\b/i],
  ["lifestyle.gifts", /\b(?:gift|gifts|birthday present|christmas present|present)\b/i],
  ["financial.bank_fees", /\b(?:fee|fees|service fee|admin fee|bank charge|monthly account fee|cash deposit fee|card fee)\b/i],
  ["financial.credit_card_interest", /\b(?:credit card interest|card interest|purchase interest)\b/i],
  ["financial.credit_card_payment", /(?:^credit\b|\bcredit payment|\bcredit card payment|\bcard payment|\bvisa payment|\bmastercard payment)/i],
  ["financial.savings_transfer", /\b(?:savings?|save|tax free savings|tfsa|notice account|money market|transfer to savings|transfer from savings|transfer to account|available balance|re-?routed)\b/i],
  ["financial.investments", /\b(?:invest|investment|allan gray|coronation|satrix|sygnia|10x|etf|shares|unit trust|equities)\b/i],
  ["financial.retirement", /\b(?:retirement|retire|pension|provident|annuity|\bra\b)\b/i],
];

function categoryTypeFor(type: string): string | null {
  if (type === "income" || type === "interest") return "income";
  if (type === "expense" || type === "fee") return "expense";
  if (type === "transfer") return "transfer";
  return null;
}

function normalise(description: string): string {
  return normaliseMerchant(description.toLowerCase());
}

function ruleMatches(rule: RuleRecord, description: string): boolean {
  const lower = description.toLowerCase();
  const pattern = rule.pattern.toLowerCase();
  const normalisedDescription = normalise(description);
  const normalisedPattern = normalise(rule.pattern);

  if (rule.matchType === "equals") return lower === pattern;
  if (rule.matchType === "starts_with") return lower.startsWith(pattern);
  if (rule.matchType === "ends_with") return lower.endsWith(pattern);
  if (rule.matchType === "normalized_contains") return normalisedDescription.includes(normalisedPattern);
  if (rule.matchType === "regex") {
    try {
      return new RegExp(rule.pattern, "iu").test(description);
    } catch {
      return false;
    }
  }

  return lower.includes(pattern);
}

/**
 * A word every past description with this merchant key must contain: the key's
 * longest word. Normalising only lowercases, drops punctuation and long numbers, and
 * splits, so each word of a key is a substring of any description that gives it.
 */
export function searchWordFor(key: string): string | null {
  const longest = key
    .replaceAll("%", " ")
    .split(" ")
    .reduce((best, word) => (word.length > best.length ? word : best), "");
  return longest.length >= 2 ? longest : null;
}

export async function suggestCategories(
  inputs: CategorySuggestionInput[],
): Promise<Array<number | null>> {
  if (inputs.length === 0) return [];

  // Past categorisations are only useful for merchants in this batch. This used to
  // read the latest 5,000 categorised transactions whatever they were, which is a
  // lot to read for one person and still missed anything older.
  const searchWords = [
    ...new Set(
      inputs
        .map((input) => searchWordFor(normalise(input.originalDescription || input.description)))
        .filter((word): word is string => word !== null),
    ),
  ];

  const [categories, rules, history] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, slug: true, type: true },
    }),
    prisma.categorizationRule.findMany({
      where: { isActive: true },
      select: {
        id: true,
        pattern: true,
        matchType: true,
        categoryId: true,
        accountId: true,
        priority: true,
      },
      orderBy: [{ priority: "desc" }, { id: "asc" }],
    }),
    searchWords.length === 0 ? [] : prisma.transaction.findMany({
      where: {
        categoryId: { not: null },
        deletedAt: null,
        OR: searchWords.flatMap((word) => [
          { description: { contains: word, mode: "insensitive" as const } },
          { originalDescription: { contains: word, mode: "insensitive" as const } },
        ]),
      },
      select: {
        accountId: true,
        categoryId: true,
        description: true,
        originalDescription: true,
        category: { select: { type: true } },
      },
      orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
      take: 5000,
    }),
  ]);

  const categoriesById = new Map<number, CategoryRecord>(categories.map((category) => [category.id, category]));
  const categoriesBySlug = new Map<string, CategoryRecord>(categories.map((category) => [category.slug, category]));
  const accountHistory = new Map<number | null, Map<string, Map<string, number>>>();
  const globalHistory = new Map<string, Map<string, number>>();

  for (const transaction of history) {
    if (transaction.categoryId === null || !transaction.category) continue;
    const type = transaction.category.type;
    const descriptions = [transaction.description, transaction.originalDescription];

    for (const description of descriptions) {
      if (!description) continue;
      const key = normalise(description);
      if (key === "") continue;

      let accountTypes = accountHistory.get(transaction.accountId);
      if (!accountTypes) {
        accountTypes = new Map();
        accountHistory.set(transaction.accountId, accountTypes);
      }
      let accountByType = accountTypes.get(type);
      if (!accountByType) {
        accountByType = new Map();
        accountTypes.set(type, accountByType);
      }
      if (!accountByType.has(key)) accountByType.set(key, transaction.categoryId);

      let globalByType = globalHistory.get(type);
      if (!globalByType) {
        globalByType = new Map();
        globalHistory.set(type, globalByType);
      }
      if (!globalByType.has(key)) globalByType.set(key, transaction.categoryId);
    }
  }

  return inputs.map((input) => {
    const wantedType = categoryTypeFor(input.type);
    if (wantedType === null) return null;

    const description = input.description;
    const normalised = normalise(input.originalDescription || input.description);

    for (const rule of rules as RuleRecord[]) {
      if (rule.accountId !== null && rule.accountId !== input.accountId) continue;
      if (!ruleMatches(rule, description)) continue;
      const category = categoriesById.get(rule.categoryId);
      if (category?.type === wantedType) return category.id;
    }

    const accountByType = accountHistory.get(input.accountId)?.get(wantedType);
    if (normalised !== "" && accountByType?.has(normalised)) return accountByType.get(normalised) ?? null;
    const globalByType = globalHistory.get(wantedType);
    if (normalised !== "" && globalByType?.has(normalised)) return globalByType.get(normalised) ?? null;

    for (const [slug, pattern] of keywordPatterns) {
      if (!pattern.test(description)) continue;
      const category = categoriesBySlug.get(slug);
      if (category?.type === wantedType) return category.id;
    }

    const fallbackSlug = wantedType === "income"
      ? "income.other"
      : wantedType === "transfer"
        ? "financial.savings_transfer"
        : "financial.other";
    return categoriesBySlug.get(fallbackSlug)?.id ?? null;
  });
}
