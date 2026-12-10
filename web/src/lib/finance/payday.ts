import { dateKey, fromDateKey, type nextPaydayDetails } from "@/lib/dates";

type Payday = ReturnType<typeof nextPaydayDetails>;

/**
 * When the next pay lands, taken from the income actually expected.
 *
 * The dashboard used to work payday out from the 25th alone, moved earlier for weekends
 * and holidays, so moving December's pay on the income page changed nothing there. Now
 * the next expected salary decides it; failing that, the next expected income of any
 * kind; failing that, the rule.
 *
 * When the expected date is the one the rule gives, the rule's reason for shifting it
 * still holds. A date moved by hand has no such reason to show.
 */
export function nextPayday(
  events: Array<{ date: string; kind: string; category_slug?: string | null }>,
  today: Date,
  rule: Payday,
): Payday {
  const todayKey = dateKey(today);
  const incoming = events
    .filter((event) => event.kind === "income" && event.date >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  const next = incoming.find((event) => event.category_slug === "income.salary") ?? incoming[0];

  if (!next || next.date === dateKey(rule.date)) return rule;

  const date = fromDateKey(next.date);
  return { date, nominalDate: date, adjusted: false, reason: null };
}
