import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { FILL_LABEL, formatValue, metricValues, type Metric } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { archiveMetric, enterTotal, moveMetric } from "./actions";

export const metadata: Metadata = { title: "Metrics" };

export default async function MetricsPage({ searchParams }: PageProps<"/metrics">) {
  const viewer = await requireArea("metrics");
  const params = await searchParams;
  const basics = await getBasics();
  const onlyClient = typeof params.client === "string" ? params.client : null;
  const showArchived = params.archived === "1";
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const supabase = await createClient();

  const [all, week, today, { data: clients }, { data: people }] = await Promise.all([
    loadMetrics({ includeArchived: showArchived }),
    loadSums(weekStart, basics.today, { byDay: false, byAgent: false }),
    loadSums(basics.today, basics.today, { byDay: false, byAgent: false }),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("profiles").select("id, full_name").eq("role", "agent"),
  ]);
  const canEdit = viewer.can("metrics", true);
  const metrics = all.filter((m) => (showArchived ? m.is_archived : true) && (!onlyClient || m.client_id === onlyClient));
  const weekValue = metricValues(all, week);
  const todayValue = metricValues(all, today);
  const clientName = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const agentName = new Map((people ?? []).map((p) => [p.id, p.full_name]));

  const groups = new Map<string, { title: string; items: Metric[] }>();
  for (const m of metrics) {
    const id = m.client_id ?? m.agent_id ?? "company";
    const title = m.client_id ? clientName.get(m.client_id) ?? "Client" : m.agent_id ? agentName.get(m.agent_id) ?? "Agent" : "Whole company";
    if (!groups.has(id)) groups.set(id, { title, items: [] });
    groups.get(id)!.items.push(m);
  }
  const here = `/metrics${onlyClient ? `?client=${onlyClient}` : ""}`;

  return (
    <>
      <PageHeader title="Metrics" subtitle={onlyClient ? `For ${clientName.get(onlyClient) ?? "this client"}` : "Everything you track"}>
        {onlyClient ? <Link href="/metrics" className="btn btn-secondary">All metrics</Link> : null}
        <Link href={showArchived ? "/metrics" : "/metrics?archived=1"} className="btn btn-secondary">{showArchived ? "Back to live metrics" : "Archived"}</Link>
        {canEdit ? <Link href={`/metrics/new${onlyClient ? `?client=${onlyClient}` : ""}`} className="btn btn-primary">Add metric</Link> : null}
      </PageHeader>

      <Flash params={params} />
      <p className="hint mx-1.5 my-0">Track anything. Each metric is entered by an agent or by you, or calculated for you. Values below are for this week.</p>

      {[...groups.entries()].map(([id, g]) => (
        <Panel key={id} title={g.title}>
          {g.items.map((m, i) => {
            const prev = g.items[i - 1];
            const next = g.items[i + 1];
            return (
              <div key={m.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
                <div className="min-w-0 flex-[3_1_220px]">
                  <div className="text-[15px] font-semibold break-words">{m.name}</div>
                  <div className="mt-0.5 text-sm leading-[1.4] text-ink-2 break-words">
                    {m.fill === "calculated" ? `Calculated: ${m.formula}` : FILL_LABEL[m.fill]}
                    {m.target_week ? `. Weekly target ${formatValue(m.kind, m.target_week)}` : m.target_day ? `. Daily target ${formatValue(m.kind, m.target_day)}` : ""}
                    {m.dimensions.length ? `. Split by ${m.dimensions.map((d) => d.label.toLowerCase()).join(" and ")}` : ""}
                  </div>
                </div>
                <div className="flex-none text-right">
                  <div className="text-lg font-semibold">{formatValue(m.kind, weekValue.get(m.id))}</div>
                  <div className="text-[13px] text-ink-2">{formatValue(m.kind, todayValue.get(m.id))} today</div>
                </div>
                {canEdit && !m.is_archived && m.fill === "manager" && !m.dimensions.length ? (
                  <form action={enterTotal.bind(null, m.id, here)} className="flex flex-none items-center gap-2">
                    <label htmlFor={`t-${m.id}`} className="sr-only">Today&apos;s total for {m.name}</label>
                    <input id={`t-${m.id}`} name="total" type="number" inputMode="decimal" min={0} step="any" required placeholder="Today" className="field !min-h-11 !w-[104px]" />
                    <button className="btn btn-secondary btn-sm">Save</button>
                  </form>
                ) : null}
                {canEdit ? (
                  <div className="flex max-w-full flex-initial flex-wrap items-center gap-2">
                    {!m.is_archived && prev ? (
                      <form action={moveMetric.bind(null, m.id, prev.id, here)}><button className="btn btn-secondary btn-sm !px-3" aria-label={`Move ${m.name} up`}>Up</button></form>
                    ) : null}
                    {!m.is_archived && next ? (
                      <form action={moveMetric.bind(null, m.id, next.id, here)}><button className="btn btn-secondary btn-sm !px-3" aria-label={`Move ${m.name} down`}>Down</button></form>
                    ) : null}
                    {m.is_archived ? (
                      <form action={archiveMetric.bind(null, m.id, false)}><button className="btn btn-secondary btn-sm">Bring back</button></form>
                    ) : <Link href={`/metrics/${m.id}`} className="btn btn-secondary btn-sm">Edit</Link>}
                  </div>
                ) : null}
              </div>
            );
          })}
        </Panel>
      ))}
      {!groups.size ? (
        <Panel>
          <Empty>
            {showArchived ? "Nothing is archived." : "No metrics yet. Add the first one, for example Calls, entered by agents, for one client."}
          </Empty>
        </Panel>
      ) : null}
    </>
  );
}
