/** Display and conversion helpers. Times are stored in UTC and shown in the company time zone. */

/** Offset of a time zone from UTC at an instant, in milliseconds. */
function zoneOffset(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(at));
  const v = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second")) - Math.floor(at / 1000) * 1000;
}

/** The instant of a wall-clock date and time ("2026-12-18", "13:30") in a time zone. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !t) throw new Error("Not a date and time");
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  let utc = wall - zoneOffset(wall, timeZone);
  utc = wall - zoneOffset(utc, timeZone); // settle across a clock change
  return new Date(utc);
}

/** "13:30" in the time zone. */
export function clockTime(iso: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(iso));
}

/** Hours with one decimal, the way the hours log shows them: 22320 seconds is "6.2". */
export function hoursText(seconds: number): string {
  return (Math.round(seconds / 360) / 10).toFixed(1);
}

export const toHours = (seconds: number) => seconds / 3600;

const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);

/** "Fri 18 Dec" */
export function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(utcDay(date)).replace(",", "");
}

/** "Fri 18" */
export function dayShort(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric" })
    .format(utcDay(date)).replace(",", "");
}

/** "15 to 28 Dec" or "29 Dec to 11 Jan" */
export function rangeLabel(start: string, end: string): string {
  const f = (d: string, month: boolean) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", ...(month ? { month: "short" } : {}) }).format(utcDay(d));
  return `${f(start, start.slice(0, 7) !== end.slice(0, 7))} to ${f(end, true)}`;
}

export function money(amount: number): string {
  // Exact to the piastre or cent: a rate of 95.5 must not read as 96. Whole amounts show no decimals.
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(amount);
}

/** "13:30" from a Postgres time value like "13:30:00". */
export const shortTime = (t: string | null) => (t ? t.slice(0, 5) : null);
