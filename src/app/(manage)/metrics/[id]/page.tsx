import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { loadMetrics } from "@/lib/metrics";
import { createClient } from "@/lib/supabase/server";
import { archiveMetric } from "../actions";
import { MetricForm } from "../metric-form";

export const metadata: Metadata = { title: "Metric" };

/** Add a metric (/metrics/new) or edit one (/metrics/<id>). */
export default async function MetricPage({ params, searchParams }: PageProps<"/metrics/[id]">) {
  await requireArea("metrics", true);
  const { id } = await params;
  const { client } = await searchParams;
  const supabase = await createClient();
  const [metrics, { data: clients }, { data: agents }] = await Promise.all([
    loadMetrics({ includeArchived: true }),
    supabase.from("clients").select("id, name").eq("is_active", true).order("name"),
    supabase.from("profiles").select("id, full_name").eq("role", "agent").neq("status", "removed").order("full_name"),
  ]);
  const metric = id === "new" ? null : metrics.find((m) => m.id === id);
  if (metric === undefined) notFound();

  const peers: Record<string, string[]> = {};
  for (const m of metrics.filter((x) => !x.is_archived)) (peers[m.client_id ?? m.agent_id ?? "company"] ??= []).push(m.key);

  return (
    <>
      <PageHeader title={metric ? metric.name : "New metric"} subtitle={metric ? "Edit metric" : "Metrics"}>
        {metric && !metric.is_archived ? (
          <form action={archiveMetric.bind(null, metric.id, true)}>
            <button className="btn btn-secondary btn-danger">Archive</button>
          </form>
        ) : null}
      </PageHeader>
      <MetricForm
        metric={metric} peers={peers}
        clients={(clients ?? []).map((c) => ({ id: c.id, name: c.name }))}
        agents={(agents ?? []).map((a) => ({ id: a.id, name: a.full_name }))}
        presetClient={typeof client === "string" ? client : null}
      />
      {metric ? <p className="hint mx-1.5 my-0">Archiving hides a metric everywhere but keeps every number ever logged against it.</p> : null}
    </>
  );
}
