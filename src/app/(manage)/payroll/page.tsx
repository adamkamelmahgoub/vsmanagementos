import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Reveal, Stat, Stats } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { loadMetrics } from "@/lib/metrics";
import { addDays, periodFor, workdayNumber } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics, loadAgents } from "@/lib/team";
import { dayLabel, money, rangeLabel } from "@/lib/time";
import { addAdjustment, addRule, approve, approveEveryone, markPaid, removeAdjustment, reopen, toggleRule } from "./actions";

export const metadata: Metadata = { title: "Payroll" };

type Line = {
  agent_id: string; status: "to_check" | "approved" | "paid"; seconds: number; hours: number; rate_egp: number;
  base_egp: number; bonus_egp: number; deduction_egp: number; total_egp: number;
  detail: { kind: "bonus" | "deduction"; label: string; amount: number; id?: string }[];
  paid_on: string | null; paid_method: string | null;
};

const STATUS = { to_check: ["To check", "status status-warn"], approved: ["Approved", "status status-ok"], paid: ["Paid", "status status-ok"] } as const;

export default async function PayrollPage({ searchParams }: PageProps<"/payroll">) {
  const viewer = await requireArea("payroll");
  const params = await searchParams;
  const basics = await getBasics();
  const current = periodFor(basics.today, basics.rule);
  const asked = typeof params.period === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.period) ? params.period : basics.today;
  const period = periodFor(asked > current.end ? basics.today : asked, basics.rule);
  const isCurrent = period.start === current.start;
  const ended = period.end < basics.today;
  const canEdit = viewer.can("payroll", true);

  const supabase = await createClient();
  const [{ data: raw, error }, agents, { data: rules }, metrics] = await Promise.all([
    supabase.rpc("payroll_overview", { p_start: period.start }),
    loadAgents({ includeRemoved: true }),
    supabase.from("bonus_rules").select("id, name, kind, metric_id, amount_egp, is_active").order("created_at"),
    loadMetrics(),
  ]);
  const agentById = new Map(agents.map((a) => [a.id, a]));
  const lines = ((raw ?? []) as Line[])
    .map((l) => ({ ...l, seconds: Number(l.seconds), hours: Number(l.hours), rate_egp: Number(l.rate_egp), base_egp: Number(l.base_egp),
      bonus_egp: Number(l.bonus_egp), deduction_egp: Number(l.deduction_egp), total_egp: Number(l.total_egp), detail: l.detail ?? [] }))
    .filter((l) => agentById.get(l.agent_id)?.status !== "removed" || l.seconds > 0 || l.status !== "to_check");

  const total = lines.reduce((t, l) => t + l.total_egp, 0);
  const approved = lines.filter((l) => l.status !== "to_check").length;
  const paid = lines.filter((l) => l.status === "paid").length;
  const day = workdayNumber(basics.today, basics.rule);
  const metricName = new Map(metrics.map((m) => [m.id, m.name]));
  const toApprove = lines.filter((l) => l.status === "to_check" && (l.seconds > 0 || l.total_egp !== 0)).length;

  return (
    <>
      <PageHeader title="Payroll" subtitle={`${isCurrent ? "This pay period" : "Pay period"}, ${rangeLabel(period.start, period.end)}`}>
        <Link href={`/payroll?period=${addDays(period.start, -1)}`} className="btn btn-secondary">Earlier</Link>
        {!isCurrent ? <Link href={`/payroll?period=${addDays(period.end, 1)}`} className="btn btn-secondary">Later</Link> : null}
        {!isCurrent ? <Link href="/payroll" className="btn btn-secondary">This period</Link> : null}
      </PageHeader>

      <Flash params={params} />
      {error ? <div className="notice notice-bad" role="alert">{error.message}</div> : null}

      <Stats>
        <Stat label={ended ? "To pay" : "To pay so far"} value={money(total)} unit="EGP"
          sub={isCurrent ? `${day.day ? `Day ${day.day} of ${day.of}. ` : ""}Ends ${dayLabel(period.end)}` : `Ended ${dayLabel(period.end)}`} />
        <Stat label="Approved" value={approved} unit={`of ${lines.length}`} sub={ended ? (toApprove ? `${toApprove} to check` : "Nothing left to check") : "Approve after the period ends"} />
        <Stat label="Paid" value={paid} unit={`of ${lines.length}`} sub="Payment happens outside the app" />
      </Stats>

      <Panel
        title="Agents"
        action={canEdit && ended && toApprove ? (
          <form action={approveEveryone.bind(null, period.start)}><SubmitButton pending="Approving…">Approve everyone</SubmitButton></form>
        ) : null}
      >
        {lines.map((l) => {
          const a = agentById.get(l.agent_id);
          const [label, tone] = STATUS[l.status];
          return (
            <div key={l.agent_id} className="tile flex flex-col gap-3 px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-[3_1_220px]">
                  <div className="text-[15px] font-semibold break-words">
                    {viewer.can("agents") ? <Link href={`/agents/${l.agent_id}`} className="no-underline">{a?.name ?? "Agent"}</Link> : a?.name ?? "Agent"}
                  </div>
                  <div className="mt-0.5 text-sm leading-[1.4] text-ink-2">
                    {l.rate_egp ? `${l.hours.toFixed(2)} h x ${money(l.rate_egp)} EGP` : `${l.hours.toFixed(2)} h, no hourly rate set`}
                    {l.bonus_egp ? ` + ${money(l.bonus_egp)} bonus` : ""}{l.deduction_egp ? ` - ${money(l.deduction_egp)} deducted` : ""}
                  </div>
                </div>
                <div className="flex-none text-lg font-semibold whitespace-nowrap">{money(l.total_egp)} EGP</div>
                <span className={`${tone} flex-none`}>
                  {label}{l.status === "paid" && l.paid_on ? `, ${dayLabel(l.paid_on)}` : ""}
                </span>
                {canEdit && l.status === "to_check" && ended ? (
                  <form action={approve.bind(null, l.agent_id, period.start)}>
                    <SubmitButton className="btn btn-secondary btn-sm" pending="…">Approve</SubmitButton>
                  </form>
                ) : null}
                {viewer.role === "owner" && l.status === "approved" ? (
                  <form action={reopen.bind(null, l.agent_id, period.start)}>
                    <SubmitButton className="btn btn-secondary btn-sm" pending="…">Reopen</SubmitButton>
                  </form>
                ) : null}
              </div>

              {l.detail.length ? (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-ink-2">
                  {l.detail.map((d, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 break-words">{d.kind === "deduction" ? "Deduction" : "Bonus"}: {d.label}</span>
                      <span className="font-semibold text-ink whitespace-nowrap">{d.kind === "deduction" ? "-" : "+"}{money(Number(d.amount))} EGP</span>
                      {canEdit && d.id && l.status === "to_check" ? (
                        <form action={removeAdjustment.bind(null, d.id, period.start)}>
                          <button className="btn btn-secondary btn-sm btn-danger !min-h-9" aria-label={`Remove ${d.label}`}>Remove</button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}

              {canEdit && l.status === "approved" ? (
                <form action={markPaid.bind(null, l.agent_id, period.start)} className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
                  <div className="min-w-0 flex-[2_1_180px]">
                    <label htmlFor={`method-${l.agent_id}`} className="label">Paid by</label>
                    <input id={`method-${l.agent_id}`} name="method" required defaultValue={a?.payoutMethod ?? ""} placeholder="Bank transfer, wallet…" className="field" />
                  </div>
                  <div className="min-w-0 flex-[1_1_150px]">
                    <label htmlFor={`on-${l.agent_id}`} className="label">Paid on</label>
                    <input id={`on-${l.agent_id}`} name="paid_on" type="date" defaultValue={basics.today} max={basics.today} className="field" />
                  </div>
                  <SubmitButton pending="Saving…">Mark as paid</SubmitButton>
                </form>
              ) : null}
              {l.status === "paid" && l.paid_method ? <div className="text-sm text-ink-2">Paid by {l.paid_method}. The payslip is in the agent&apos;s Pay tab.</div> : null}
            </div>
          );
        })}
        {!lines.length ? <Empty>No agents yet. Payroll fills in by itself from clocked hours.</Empty> : null}

        {canEdit ? (
          <Reveal label="Add bonus or deduction">
            <form action={addAdjustment.bind(null, period.start)} className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-[2_1_180px]">
                <label htmlFor="adj-agent" className="label">Agent</label>
                <select id="adj-agent" name="agent" required className="field" defaultValue="">
                  <option value="" disabled>Choose</option>
                  {lines.filter((l) => l.status === "to_check").map((l) => <option key={l.agent_id} value={l.agent_id}>{agentById.get(l.agent_id)?.name}</option>)}
                </select>
              </div>
              <div className="min-w-0 flex-[1_1_140px]">
                <label htmlFor="adj-kind" className="label">Kind</label>
                <select id="adj-kind" name="kind" className="field"><option value="bonus">Bonus</option><option value="deduction">Deduction</option></select>
              </div>
              <div className="min-w-0 flex-[1_1_130px]">
                <label htmlFor="adj-amount" className="label">Amount (EGP)</label>
                <input id="adj-amount" name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required className="field" />
              </div>
              <div className="min-w-0 flex-[3_1_220px]">
                <label htmlFor="adj-note" className="label">What for</label>
                <input id="adj-note" name="note" required maxLength={160} className="field" />
              </div>
              <SubmitButton pending="Adding…">Add</SubmitButton>
            </form>
          </Reveal>
        ) : null}
      </Panel>

      <Panel title="Bonus rules">
        <p className="hint mx-1 mt-0 mb-1">Rules add bonuses to payroll for you, from the numbers agents log. Changing a rule never changes payroll that is already approved.</p>
        {(rules ?? []).map((r) => (
          <div key={r.id} className="tile flex flex-wrap items-center gap-3.5 px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold break-words">{r.name}</div>
              <div className="mt-0.5 text-sm text-ink-2">
                {r.kind === "top_per_week"
                  ? `${money(Number(r.amount_egp))} EGP each week to whoever has the most ${metricName.get(r.metric_id) ?? "of the metric"}`
                  : `${money(Number(r.amount_egp))} EGP for every one of ${metricName.get(r.metric_id) ?? "the metric"}`}
              </div>
            </div>
            <span className={r.is_active ? "status status-ok" : "status"}>{r.is_active ? "On" : "Off"}</span>
            {canEdit ? (
              <form action={toggleRule.bind(null, r.id, !r.is_active, period.start)}>
                <button className="btn btn-secondary btn-sm">{r.is_active ? "Turn off" : "Turn on"}</button>
              </form>
            ) : null}
          </div>
        ))}
        {!(rules ?? []).length ? <Empty>No rules yet. A rule can pay, for example, 300 EGP to the top booker each week.</Empty> : null}
        {canEdit ? (
          <Reveal label="Add rule">
            {metrics.length ? (
              <form action={addRule.bind(null, period.start)} className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-[2_1_200px]">
                  <label htmlFor="rule-name" className="label">Name</label>
                  <input id="rule-name" name="name" required maxLength={80} placeholder="Top booker" className="field" />
                </div>
                <div className="min-w-0 flex-[2_1_200px]">
                  <label htmlFor="rule-kind" className="label">Pays</label>
                  <select id="rule-kind" name="kind" className="field">
                    <option value="top_per_week">The top agent each week</option>
                    <option value="per_unit">For every one logged</option>
                  </select>
                </div>
                <div className="min-w-0 flex-[2_1_200px]">
                  <label htmlFor="rule-metric" className="label">Metric</label>
                  <select id="rule-metric" name="metric" required className="field" defaultValue="">
                    <option value="" disabled>Choose</option>
                    {metrics.filter((m) => m.fill !== "calculated").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div className="min-w-0 flex-[1_1_130px]">
                  <label htmlFor="rule-amount" className="label">Amount (EGP)</label>
                  <input id="rule-amount" name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required className="field" />
                </div>
                <SubmitButton pending="Adding…">Add rule</SubmitButton>
              </form>
            ) : <div className="text-[15px] text-ink-2">Rules pay from metrics. Add a metric first, under Metrics.</div>}
          </Reveal>
        ) : null}
      </Panel>
    </>
  );
}
