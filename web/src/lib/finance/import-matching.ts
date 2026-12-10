import { dateKey } from "@/lib/dates";
import { normaliseDetectedDescription } from "@/lib/finance/shared";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far apart a pending charge and the posted line that settles it may be. */
export const SETTLE_WINDOW_DAYS = 5;

/** Words that say what kind of line it is, not who was paid. */
const GENERIC_WORDS = new Set(["payment", "purchase", "debit", "credit", "card", "online", "transfer"]);

/** The words in a bank description that can name a merchant: four letters or more. */
export function merchantWords(description: string): string[] {
  return normaliseDetectedDescription(description)
    .split(" ")
    .filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word));
}

function sharesMerchantWord(a: string, b: string): boolean {
  const words = new Set(merchantWords(a));
  return merchantWords(b).some((word) => words.has(word));
}

export type PendingCandidate = {
  id: number;
  occurredOn: Date;
  amountMinor: bigint;
  description: string;
  originalDescription?: string | null;
};

/**
 * The pending charge a posted statement line settles, if any.
 *
 * It must be on the same account (the caller's query), for exactly the same amount,
 * and within five days. A settled charge is often worded differently
 * ("APPLE.COM/BILL ITUNES.COM IE" pending, "APPLE.COM/BILL 199.99 ZAR" posted), so
 * the wording cannot be required. It does break ties: with two pending charges of
 * the same amount in the window, the one that names the same merchant wins, then
 * the closer date. Before, the first by date won, so two R50 charges from different
 * shops a day apart could settle the wrong way round.
 */
export function pickPendingToSettle<T extends PendingCandidate>(
  candidates: T[],
  line: { occurredOn: Date; amountMinor: bigint; description: string; originalDescription?: string | null },
  taken: ReadonlySet<number>,
): T | undefined {
  const lineText = `${line.description} ${line.originalDescription ?? ""}`;
  let best: { candidate: T; named: boolean; distance: number } | undefined;

  for (const candidate of candidates) {
    if (taken.has(candidate.id) || candidate.amountMinor !== line.amountMinor) continue;

    const distance = Math.abs(candidate.occurredOn.getTime() - line.occurredOn.getTime());
    if (distance > SETTLE_WINDOW_DAYS * DAY_MS) continue;

    const named = sharesMerchantWord(
      `${candidate.description} ${candidate.originalDescription ?? ""}`,
      lineText,
    );
    const better = !best
      || (named && !best.named)
      || (named === best.named && distance < best.distance);
    if (better) best = { candidate, named, distance };
  }

  return best?.candidate;
}

/**
 * The dates to look for duplicates in: the batch's own, plus a week either side.
 *
 * Every duplicate key includes the date, so a line can only repeat one from the same
 * day. The extra week covers a date someone corrected while reviewing an earlier
 * import, whose original line still carries the old date's key.
 */
export function lookupWindow(dates: Date[], marginDays = 7): { from: Date; to: Date } | null {
  if (dates.length === 0) return null;
  const times = dates.map((date) => new Date(`${dateKey(date)}T00:00:00.000Z`).getTime());
  return {
    from: new Date(Math.min(...times) - marginDays * DAY_MS),
    to: new Date(Math.max(...times) + (marginDays + 1) * DAY_MS),
  };
}
