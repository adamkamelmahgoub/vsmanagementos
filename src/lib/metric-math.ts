import { evaluate } from "@/lib/formula";

export type Dimension = { key: string; label: string; options: string[] };
export type MetricKind = "number" | "money" | "percent" | "duration";
export type MetricFill = "agent" | "manager" | "calculated";

export type Metric = {
  id: string;
  key: string;
  name: string;
  scope: "company" | "client" | "agent";
  client_id: string | null;
  agent_id: string | null;
  kind: MetricKind;
  fill: MetricFill;
  formula: string | null;
  target_day: number | null;
  target_week: number | null;
  target_month: number | null;
  dimensions: Dimension[];
  show_agent: boolean;
  show_client: boolean;
  show_today: boolean;
  position: number;
  is_archived: boolean;
};

export type Entry = { metric_id: string; agent_id?: string | null; date: string; dims: Record<string, string>; value: number };

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Tidies a row from the database or from the client page function. */
export function toMetric(row: Record<string, unknown>): Metric {
  return {
    id: String(row.id), key: String(row.key), name: String(row.name),
    scope: (row.scope as Metric["scope"]) ?? "client",
    client_id: (row.client_id as string) ?? null, agent_id: (row.agent_id as string) ?? null,
    kind: row.kind as MetricKind, fill: row.fill as MetricFill, formula: (row.formula as string) ?? null,
    target_day: num(row.target_day), target_week: num(row.target_week), target_month: num(row.target_month),
    dimensions: Array.isArray(row.dimensions) ? (row.dimensions as Dimension[]) : [],
    show_agent: row.show_agent !== false, show_client: row.show_client === true || row.shared === true,
    show_today: row.show_today === true, position: Number(row.position ?? 0), is_archived: row.is_archived === true,
  };
}

export function toEntry(row: Record<string, unknown>): Entry {
  return {
    metric_id: String(row.metric_id), agent_id: (row.agent_id as string) ?? null,
    date: String(row.date ?? row.business_date), dims: (row.dims as Record<string, string>) ?? {}, value: Number(row.value),
  };
}

/** Metrics that can appear in each other's formulas: the same client, the same agent, or the company set. */
const groupOf = (m: Metric) => m.client_id ?? m.agent_id ?? "company";

/**
 * The value of every metric over a set of entries. Entered metrics are summed;
 * calculated ones are worked out from the others in their set. Null means "cannot say yet".
 */
export function metricValues(metrics: Metric[], entries: Entry[]): Map<string, number | null> {
  const sums = new Map<string, number>();
  for (const e of entries) sums.set(e.metric_id, (sums.get(e.metric_id) ?? 0) + e.value);

  const out = new Map<string, number | null>();
  for (const m of metrics) if (m.fill !== "calculated") out.set(m.id, sums.get(m.id) ?? 0);
  // Two passes, so a formula can use another calculated metric.
  for (let pass = 0; pass < 2; pass++) {
    for (const m of metrics) {
      if (m.fill !== "calculated" || !m.formula) continue;
      const vars: Record<string, number | null> = {};
      for (const other of metrics) {
        if (other.id !== m.id && groupOf(other) === groupOf(m)) vars[other.key] = out.get(other.id) ?? null;
      }
      out.set(m.id, evaluate(m.formula, vars));
    }
  }
  return out;
}

/** How a value reads on screen. Durations are kept in minutes. */
export function formatValue(kind: MetricKind, value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  if (kind === "percent") return `${trim(value, 1)}%`;
  if (kind === "money") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  if (kind === "duration") {
    const minutes = Math.round(value);
    return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
}

const trim = (v: number, places: number) => String(Number(v.toFixed(places)));

export const KIND_LABEL: Record<MetricKind, string> = { number: "Number", money: "Money", percent: "Percent", duration: "Time" };
export const FILL_LABEL: Record<MetricFill, string> = { agent: "Agent enters it", manager: "You enter it", calculated: "Calculated" };

/** Totals split by one dimension, in the order the options were defined, then anything else. */
export function breakdown(metric: Metric, dim: Dimension, entries: Entry[]): { option: string; value: number }[] {
  const sums = new Map<string, number>();
  for (const e of entries) {
    if (e.metric_id !== metric.id) continue;
    const option = e.dims[dim.key] ?? "Not set";
    sums.set(option, (sums.get(option) ?? 0) + e.value);
  }
  const order = [...dim.options, ...[...sums.keys()].filter((k) => !dim.options.includes(k))];
  return order.filter((o) => sums.has(o)).map((option) => ({ option, value: sums.get(option)! }));
}

/** Share of a target reached, 0 to 1 (capped), or null without a target. */
export function progress(value: number | null | undefined, target: number | null): number | null {
  if (!target || value === null || value === undefined) return null;
  return Math.max(0, Math.min(1, value / target));
}

export type Health = { label: string; tone: "ok" | "warn" | "bad" | "none" };

/**
 * Client health from this week's numbers against the weekly targets, allowing for how much
 * of the working week has passed. The weakest metric decides.
 */
export function health(metrics: Metric[], weekValues: Map<string, number | null>, weekShare: number): Health {
  const ratios = metrics.flatMap((m) => {
    const v = weekValues.get(m.id);
    if (!m.target_week || v === null || v === undefined || weekShare <= 0) return [];
    return [v / (m.target_week * weekShare)];
  });
  if (!ratios.length) return { label: "No targets yet", tone: "none" };
  const low = Math.min(...ratios);
  if (low >= 0.9) return { label: "On track", tone: "ok" };
  if (low >= 0.6) return { label: "Behind", tone: "warn" };
  return { label: "At risk", tone: "bad" };
}
