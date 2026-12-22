const TIME_ZONE = "Africa/Johannesburg";

export function dateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function fromDateKey(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

export function startOfDay(date: Date): Date {
  return fromDateKey(dateKey(date));
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function daysUntil(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);
}

export function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function endOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
}

export function addMonthsNoOverflow(date: Date, months: number): Date {
  const day = date.getUTCDate();
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
  const lastDay = endOfMonth(target).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

/** A month after `date`, on `dayOfMonth` or the last day of a month that is shorter. */
export function nextMonthOnDay(date: Date, dayOfMonth: number): Date {
  const next = addMonthsNoOverflow(date, 1);
  next.setUTCDate(Math.min(dayOfMonth, endOfMonth(next).getUTCDate()));
  return startOfDay(next);
}

/** A date that comes round every month: `date` until that day is over, then the next one. */
export function monthlyDateFrom(date: Date, dayOfMonth: number, today: Date): Date {
  const from = startOfDay(today);
  let next = startOfDay(date);
  while (next < from) next = nextMonthOnDay(next, dayOfMonth);
  return next;
}

function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

export function southAfricanHolidays(year: number): Set<string> {
  const easter = easterSunday(year);
  const keys = [
    `${year}-01-01`,
    `${year}-03-21`,
    `${year}-04-27`,
    `${year}-05-01`,
    `${year}-06-16`,
    `${year}-08-09`,
    `${year}-09-24`,
    `${year}-12-16`,
    `${year}-12-25`,
    `${year}-12-26`,
    dateKey(addDays(easter, -2)),
    dateKey(addDays(easter, 1)),
  ];

  for (const key of [...keys]) {
    const day = fromDateKey(key).getUTCDay();
    if (day === 0) {
      keys.push(dateKey(addDays(fromDateKey(key), 1)));
    }
  }

  return new Set(keys);
}

export function previousBusinessDay(date: Date): Date {
  let cursor = startOfDay(date);
  while (true) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6 && !southAfricanHolidays(cursor.getUTCFullYear()).has(dateKey(cursor))) {
      return cursor;
    }
    cursor = addDays(cursor, -1);
  }
}

export function nextPaydayDetails(from: Date, paydayDay: number) {
  const day = Math.max(1, Math.min(31, paydayDay));
  const detailsForMonth = (month: Date) => {
    const nominal = addDays(month, Math.min(day, endOfMonth(month).getUTCDate()) - 1);
    const adjusted = previousBusinessDay(nominal);
    const nominalKey = dateKey(nominal);
    return {
      date: adjusted,
      nominalDate: nominal,
      adjusted: dateKey(adjusted) !== nominalKey,
      reason: dateKey(adjusted) === nominalKey
        ? null
        : nominal.getUTCDay() === 0 || nominal.getUTCDay() === 6
          ? "weekend"
          : "public_holiday",
    };
  };

  const currentMonth = detailsForMonth(startOfMonth(from));
  const details = currentMonth.date < startOfDay(from)
    ? detailsForMonth(addMonthsNoOverflow(startOfMonth(from), 1))
    : currentMonth;

  return details;
}
