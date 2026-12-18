/**
 * Pay period dates. Pure calendar math on business dates (YYYY-MM-DD), so it
 * never depends on the server's or the device's time zone.
 *
 * The rule lives in Settings: an anchor date (the first day of the first
 * period), a length in days, and which weekdays are workdays (1 = Monday … 7 = Sunday).
 */
export type PayPeriodRule = {
  anchor: string;
  days: number;
  workdays: number[];
};

export type PayPeriod = {
  index: number;
  start: string;
  end: string;
  workdays: string[];
};

export const DEFAULT_RULE: PayPeriodRule = { anchor: "2026-12-15", days: 14, workdays: [1, 2, 3, 4, 5] };

const DAY = 86_400_000;

function toUtc(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Not a date: ${date}`);
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (new Date(t).toISOString().slice(0, 10) !== date) throw new Error(`Not a date: ${date}`);
  return t;
}

const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  return fromUtc(toUtc(date) + n * DAY);
}

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  return new Date(toUtc(date)).getUTCDay() || 7;
}

export function periodByIndex(index: number, rule: PayPeriodRule = DEFAULT_RULE): PayPeriod {
  const start = addDays(rule.anchor, index * rule.days);
  const all = Array.from({ length: rule.days }, (_, i) => addDays(start, i));
  return {
    index,
    start,
    end: all[all.length - 1],
    workdays: all.filter((d) => rule.workdays.includes(isoWeekday(d))),
  };
}

/** The period a business date falls in. Dates before the anchor get a negative index. */
export function periodFor(date: string, rule: PayPeriodRule = DEFAULT_RULE): PayPeriod {
  const index = Math.floor((toUtc(date) - toUtc(rule.anchor)) / (rule.days * DAY));
  return periodByIndex(index, rule);
}

/** "Day 4 of 10": which workday of the period this date is, or null on a non-workday. */
export function workdayNumber(date: string, rule: PayPeriodRule = DEFAULT_RULE) {
  const period = periodFor(date, rule);
  const i = period.workdays.indexOf(date);
  return { day: i === -1 ? null : i + 1, of: period.workdays.length };
}

/** Today's business date in a time zone, from a UTC instant. */
export function businessDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instant);
}
