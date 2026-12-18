import { metricValues, toEntry, toMetric, type Entry, type Metric } from "@/lib/metric-math";
import { addDays, isoWeekday } from "@/lib/pay-period";

/** What the client results functions return: one client's shared numbers and who is on shift. */
export type ClientPage = {
  client: string;
  company: string;
  today: string;
  timezone: string;
  metrics: Metric[];
  entries: Entry[];
  live: { name: string; since: string; on_break: boolean }[];
};

export function parsePage(json: unknown): ClientPage | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (typeof j.client !== "string") return null;
  return {
    client: j.client, company: String(j.company ?? "Victory Sync"), today: String(j.today), timezone: String(j.timezone ?? "UTC"),
    metrics: ((j.metrics as Record<string, unknown>[]) ?? []).map(toMetric),
    entries: ((j.entries as Record<string, unknown>[]) ?? []).map(toEntry),
    live: (j.live as ClientPage["live"]) ?? [],
  };
}

export type RangeKey = "today" | "week" | "month";
export const RANGE_LABEL: Record<RangeKey, string> = { today: "Today", week: "This week", month: "This month" };

export function rangeOf(key: RangeKey, today: string): [string, string] {
  if (key === "today") return [today, today];
  if (key === "week") return [addDays(today, 1 - isoWeekday(today)), today];
  return [`${today.slice(0, 8)}01`, today];
}

/** The earliest day a page needs so that today, this week and this month can all be shown. */
export function pageStart(today: string): string {
  const week = rangeOf("week", today)[0];
  const month = rangeOf("month", today)[0];
  return week < month ? week : month;
}

export const within = (entries: Entry[], from: string, to: string) => entries.filter((e) => e.date >= from && e.date <= to);

/** Each shared metric with its value today, this week and this month. */
export function pageSummary(page: ClientPage) {
  const values = Object.fromEntries((["today", "week", "month"] as RangeKey[]).map((k) => {
    const [from, to] = rangeOf(k, page.today);
    return [k, metricValues(page.metrics, within(page.entries, from, to))];
  })) as Record<RangeKey, Map<string, number | null>>;
  return page.metrics.filter((m) => m.show_client).map((metric) => ({
    metric,
    today: values.today.get(metric.id) ?? null,
    week: values.week.get(metric.id) ?? null,
    month: values.month.get(metric.id) ?? null,
  }));
}

/** How much of the working week has passed, counting today as done: 3 of 5 days is 0.6. */
export function weekShare(today: string, workdays: number[]): number {
  if (!workdays.length) return 1;
  const done = workdays.filter((d) => d <= isoWeekday(today)).length;
  return done / workdays.length;
}
