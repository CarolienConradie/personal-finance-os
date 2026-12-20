import { addDays, dateKey, fromDateKey, type nextPaydayDetails } from "@/lib/dates";

type Payday = ReturnType<typeof nextPaydayDetails>;

/** An expected pay already marked received, as the database gives it. */
type ReceivedPay = {
  expectedDate: Date;
  scheduledDate: Date | null;
  incomeSource: { kind: string; category: { slug: string } | null };
};

/** Days within which a pay day from the rule is the pay already in, landing elsewhere. */
const samePayDays = 15;

/**
 * Whether an income is a salary. Its category says so when it has one; failing that,
 * its kind does. Incomes saved from a payslip used to get no category at all.
 */
function isSalary(source: ReceivedPay["incomeSource"]): boolean {
  return source.category ? source.category.slug === "income.salary" : source.kind === "salary";
}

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
 *
 * A salary already received for a day still to come, such as one paid early, means that
 * pay is in, so the rule looks past it. A pay day from the rule within half a month of
 * that pay is the same pay on another day (an income paid on the 18th while settings
 * say the 25th), so the rule looks past that too. Without this, December's pay landing
 * on the 18th left the dashboard counting down to the 24th.
 *
 * Other money you entered yourself for a later date, such as a sale, is not a payday.
 */
export function nextPayday(
  events: Array<{ date: string; kind: string; category_slug?: string | null; status?: string }>,
  today: Date,
  rule: (from: Date) => Payday,
  received: ReceivedPay[] = [],
): Payday {
  const todayKey = dateKey(today);
  const paidUpTo = received
    .filter((pay) => isSalary(pay.incomeSource))
    // The day a pay was meant for: the later of where it sits and where the schedule
    // put it, so a pay moved by hand counts for its own day.
    .map((pay) => dateKey(pay.scheduledDate && pay.scheduledDate > pay.expectedDate ? pay.scheduledDate : pay.expectedDate))
    .filter((date) => date >= todayKey)
    .sort()
    .at(-1);

  let ruled = rule(paidUpTo ? addDays(fromDateKey(paidUpTo), 1) : today);
  if (paidUpTo && ruled.date < addDays(fromDateKey(paidUpTo), samePayDays)) {
    ruled = rule(addDays(ruled.date, 1));
  }

  const incoming = events
    .filter((event) => event.kind === "income" && event.date >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  const next = incoming.find((event) => event.category_slug === "income.salary")
    ?? incoming.find((event) => event.status !== "entered");

  if (!next || next.date === dateKey(ruled.date)) return ruled;

  const date = fromDateKey(next.date);
  return { date, nominalDate: date, adjusted: false, reason: null };
}
