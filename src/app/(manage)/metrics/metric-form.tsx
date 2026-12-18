"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import type { Metric } from "@/lib/metric-math";
import { saveMetric } from "./actions";

type Option = { id: string; name: string };

export function MetricForm({ metric, clients, agents, presetClient, peers }: {
  metric: Metric | null; clients: Option[]; agents: Option[]; presetClient: string | null;
  /** Short names per set, so the formula help can list what is available. */
  peers: Record<string, string[]>;
}) {
  const [state, action] = useActionState(saveMetric.bind(null, metric?.id ?? null), {});
  // Controlled, because a form is reset after it is sent and an error should not wipe the entries.
  const [v, setV] = useState({
    name: metric?.name ?? "", key: metric?.key ?? "",
    scope: metric?.scope ?? (presetClient ? "client" : "company"),
    client_id: metric?.client_id ?? presetClient ?? "", agent_id: metric?.agent_id ?? "",
    kind: metric?.kind ?? "number", fill: metric?.fill ?? "agent", formula: metric?.formula ?? "",
    target_day: metric?.target_day?.toString() ?? "", target_week: metric?.target_week?.toString() ?? "", target_month: metric?.target_month?.toString() ?? "",
    dimensions: (metric?.dimensions ?? []).map((d) => `${d.label}: ${d.options.join(", ")}`).join("\n"),
    show_agent: metric?.show_agent ?? true, show_client: metric?.show_client ?? false, show_today: metric?.show_today ?? false,
  });
  const set = <K extends keyof typeof v>(k: K) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const flip = (k: "show_agent" | "show_client" | "show_today") => (e: { target: { checked: boolean } }) => setV((s) => ({ ...s, [k]: e.target.checked }));
  const group = v.scope === "client" ? v.client_id : v.scope === "agent" ? v.agent_id : "company";
  const available = (peers[group] ?? []).filter((k) => k !== metric?.key);
  const editing = !!metric;

  return (
    <form action={action} className="glass flex max-w-[760px] flex-col gap-5 p-6">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="name" className="label">Name</label>
          <input id="name" name="name" required maxLength={80} value={v.name} onChange={set("name")} placeholder="Meetings booked" className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="key" className="label">Short name, for formulas</label>
          <input id="key" name="key" maxLength={40} value={v.key} onChange={set("key")} placeholder="Made from the name if left empty" className="field" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="scope" className="label">Belongs to</label>
          <select id="scope" name="scope" value={v.scope} onChange={set("scope")} disabled={editing} className="field">
            <option value="company">Whole company</option>
            <option value="client">One client</option>
            <option value="agent">One agent</option>
          </select>
        </div>
        {v.scope === "client" ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="client_id" className="label">Client</label>
            <select id="client_id" name="client_id" value={v.client_id} onChange={set("client_id")} disabled={editing} required className="field">
              <option value="" disabled>Choose</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        ) : null}
        {v.scope === "agent" ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="agent_id" className="label">Agent</label>
            <select id="agent_id" name="agent_id" value={v.agent_id} onChange={set("agent_id")} disabled={editing} required className="field">
              <option value="" disabled>Choose</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      {editing ? <div className="hint -mt-2">What a metric belongs to cannot change after it is made, so its history stays true.</div> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="kind" className="label">Kind</label>
          <select id="kind" name="kind" value={v.kind} onChange={set("kind")} className="field">
            <option value="number">Number</option>
            <option value="money">Money</option>
            <option value="percent">Percent</option>
            <option value="duration">Time (minutes)</option>
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="fill" className="label">Filled by</label>
          <select id="fill" name="fill" value={v.fill} onChange={set("fill")} className="field">
            <option value="manager">I enter it</option>
            <option value="agent">Agent enters it</option>
            <option value="calculated">Calculated</option>
          </select>
        </div>
      </div>

      {v.fill === "calculated" ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="formula" className="label">Formula</label>
          <input id="formula" name="formula" required value={v.formula} onChange={set("formula")} placeholder="booked / conversations * 100" className="field" aria-describedby="formula-help" />
          <div id="formula-help" className="hint">
            Use short names, numbers, + - * / and brackets.{" "}
            {available.length ? `In this set: ${available.join(", ")}.` : "There are no other metrics in this set yet, so add the ones it uses first."}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor="dimensions" className="label">Breakdowns (optional)</label>
          <textarea id="dimensions" name="dimensions" rows={3} value={v.dimensions} onChange={set("dimensions")} placeholder={"Lead source: Website, Referral, Ads\nLead type: New, Returning"} className="field !h-auto py-3" aria-describedby="dim-help" />
          <div id="dim-help" className="hint">One per line: a name, a colon, then the choices separated by commas. Each entry is then logged against a choice.</div>
        </div>
      )}

      <fieldset className="m-0 grid gap-4 border-0 p-0 sm:grid-cols-3">
        <legend className="label mb-2 p-0">Target (optional)</legend>
        <div className="flex flex-col gap-2">
          <label htmlFor="target_day" className="hint">Per day</label>
          <input id="target_day" name="target_day" type="number" inputMode="decimal" min={0} step="any" value={v.target_day} onChange={set("target_day")} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="target_week" className="hint">Per week</label>
          <input id="target_week" name="target_week" type="number" inputMode="decimal" min={0} step="any" value={v.target_week} onChange={set("target_week")} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="target_month" className="hint">Per month</label>
          <input id="target_month" name="target_month" type="number" inputMode="decimal" min={0} step="any" value={v.target_month} onChange={set("target_month")} className="field" />
        </div>
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="label mb-1 p-0">Where it shows</legend>
        {([["show_agent", "In the agent app"], ["show_client", "On the client's results page and reports"], ["show_today", "On your Today screen"]] as const).map(([k, text]) => (
          <label key={k} className="flex items-center gap-3 text-[15px]">
            <input type="checkbox" name={k} checked={v[k]} onChange={flip(k)} className="switch" />
            <span>{text}</span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-wrap gap-2.5">
        <SubmitButton>Save metric</SubmitButton>
        <Link href={v.client_id && v.scope === "client" ? `/metrics?client=${v.client_id}` : "/metrics"} className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
