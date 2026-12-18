import "server-only";
import { createClient } from "@/lib/supabase/server";
import { toEntry, toMetric, type Entry, type Metric } from "@/lib/metric-math";

/** Metric definitions the viewer may see (row level security decides), in display order. */
export async function loadMetrics(opts: { clientId?: string; includeArchived?: boolean } = {}): Promise<Metric[]> {
  const supabase = await createClient();
  let q = supabase.from("metric_definitions").select("*").order("position").order("name");
  if (opts.clientId) q = q.eq("client_id", opts.clientId);
  if (!opts.includeArchived) q = q.eq("is_archived", false);
  const { data } = await q;
  return (data ?? []).map(toMetric);
}

/**
 * Numbers added up in the database, so a busy week is a few hundred rows, not thousands.
 * byDay and byAgent choose how finely they are split.
 */
export async function loadSums(from: string, to: string, opts: { byDay?: boolean; byAgent?: boolean } = {}): Promise<Entry[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("metric_sums", {
    p_from: from, p_to: to, p_by_day: opts.byDay ?? true, p_by_agent: opts.byAgent ?? true,
  }).limit(5000);
  return ((data ?? []) as Record<string, unknown>[]).map(toEntry);
}

/** The metrics an agent fills in: their client's set, their own, and the company's. */
export const agentFills = (metrics: Metric[]) => metrics.filter((m) => m.fill === "agent" && m.show_agent);
