import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Progress, Reveal, Stat, Stats, TONE } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { weekShare } from "@/lib/client-page";
import { env } from "@/lib/env";
import { formatValue, health, metricValues, progress } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays, isoWeekday, periodFor } from "@/lib/pay-period";
import { scheduleText, type Schedule } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { liveStatus, TONE_CLASS } from "@/lib/live-status";
import { getBasics, loadAgents, loadShifts } from "@/lib/team";
import { dayLabel, hoursText, money, rangeLabel } from "@/lib/time";
import { addToClient, assignClient } from "../../agents/actions";
import { addTask, removeTask, sendResults, toggleTask } from "../actions";

export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  const viewer = await requireArea("clients");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const query = await searchParams;
  const basics = await getBasics();
  const period = periodFor(basics.today, basics.rule);
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const supabase = await createClient();

  const [{ data: client }, { data: d }, { data: tasks }, { data: moneyRows }, metrics, sums, agents, shifts, { data: logins }, { data: schedules }] = await Promise.all([
    supabase.from("clients").select("id, name, is_active").eq("id", id).maybeSingle(),
    supabase.from("client_details").select("*").eq("client_id", id).maybeSingle(),
    supabase.from("client_tasks").select("id, label, is_done").eq("client_id", id).order("position").order("created_at"),
    supabase.rpc("client_money", { p_from: period.start, p_to: period.end }),
    loadMetrics({ clientId: id }), loadSums(weekStart, basics.today, { byDay: false, byAgent: false }), loadAgents(), loadShifts(weekStart < period.start ? weekStart : period.start, period.end),
    supabase.from("profiles").select("id, full_name, email, status").eq("client_id", id).eq("role", "client_viewer").neq("status", "removed"),
    viewer.can("reports")
      ? supabase.from("report_schedules").select("id, name, kind, client_id, recipients, send_time, days, is_on, last_sent_on").eq("client_id", id)
      : Promise.resolve({ data: [] as Schedule[] }),
  ]);
  if (!client) notFound();

  const m = ((moneyRows ?? []) as { client_id: string; seconds: number; bill_usd: number | null; cost_usd: number | null }[]).find((r) => r.client_id === id);
  const bill = m?.bill_usd != null ? Number(m.bill_usd) : null;
  const cost = m?.cost_usd != null ? Number(m.cost_usd) : null;
  const values = metricValues(metrics, sums);
  const h = health(metrics, values, weekShare(basics.today, basics.rule.workdays));
  const team = agents.filter((a) => a.clientId === id && a.status !== "removed");
  const canEdit = viewer.can("clients", true);
  const canAssign = viewer.can("agents", true);
  const others = agents.filter((a) => a.clientId !== id);
  const targets = metrics.filter((x) => x.target_week || x.show_client);
  const schedule = ((schedules ?? []) as Schedule[]).find((s) => s.is_on) ?? (schedules ?? [])[0] as Schedule | undefined;
  const done = (tasks ?? []).filter((t) => t.is_done).length;

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href="/clients" className="text-[15px] font-medium">Back to clients</Link></div>
      <PageHeader title={client.name} subtitle={d?.service ?? (client.is_active ? "Client" : "Ended client")}>
        <span className={`${TONE[h.tone]} !text-[15px]`}>{client.is_active ? h.label : "Ended"}</span>
        {canEdit ? <Link href={`/clients/${id}/edit`} className="btn btn-secondary">Edit</Link> : null}
      </PageHeader>
      <Flash params={query} />

      <Stats>
        <Stat label="Hours this period" value={hoursText(Number(m?.seconds ?? 0))} sub={rangeLabel(period.start, period.end)} />
        <Stat label="To bill" value={bill !== null ? `$${money(bill)}` : "Not set"} sub={d?.bill_rate_usd != null ? `$${Number(d.bill_rate_usd)} per hour` : "Set a bill rate to see this"} />
        {cost !== null ? <Stat label="Agent cost" value={`$${money(cost)}`} sub="Hours at each agent's rate" /> : null}
        {cost !== null && bill !== null ? (
          <Stat label="Profit" value={`$${money(bill - cost)}`} sub={bill > 0 ? `${Math.round(((bill - cost) / bill) * 100)}% margin` : undefined} />
        ) : null}
      </Stats>

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[3_1_380px] flex-col gap-[18px]">
          <Panel title="This week against target" action={viewer.can("metrics") ? <Link href={`/metrics?client=${id}`} className="btn btn-secondary btn-sm">Edit metrics</Link> : null}>
            {targets.map((x) => {
              const v = values.get(x.id);
              const p = progress(v, x.target_week);
              return (
                <div key={x.id} className="tile px-4 py-3.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-[15px] font-semibold break-words">{x.name}</span>
                    <span className="flex-none text-[15px]">
                      <span className="font-semibold">{formatValue(x.kind, v)}</span>
                      {x.target_week ? <span className="text-ink-2"> of {formatValue(x.kind, x.target_week)}</span> : null}
                    </span>
                  </div>
                  {p !== null ? <div className="mt-2.5"><Progress share={p} label={`${x.name} this week against target`} /></div> : null}
                </div>
              );
            })}
            {!targets.length ? <Empty>No metrics for this client yet. Add what you track for them, and set weekly targets to see health.</Empty> : null}
          </Panel>

          <Panel title="Next move" action={viewer.can("reports", true) ? (
            <form action={sendResults.bind(null, id)}><SubmitButton className="btn btn-secondary btn-sm" pending="Sending…">Send results</SubmitButton></form>
          ) : null}>
            <div className="tile px-4 py-3.5 text-[15px] leading-[1.5] break-words whitespace-pre-wrap">{d?.next_move ?? "Nothing noted. Add the next step with this client under Edit."}</div>
          </Panel>

          <Panel title="Script and notes">
            <div className="tile px-4 py-3.5 text-[15px] leading-[1.5] break-words whitespace-pre-wrap">{d?.script_notes ?? "No script or notes yet."}</div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-[18px]">
          <Panel>
            <div className="px-1">
              <div className="row"><span className="flex-1 text-ink-2">Health</span><span className="font-semibold">{h.label}</span></div>
              <div className="row"><span className="flex-1 text-ink-2">Started</span><span className="font-semibold">{d?.start_date ? dayLabel(d.start_date) : "Not set"}</span></div>
              <div className="row"><span className="flex-1 text-ink-2">Next date</span><span className="font-semibold">{d?.next_date ? dayLabel(d.next_date) : "Not set"}</span></div>
              <div className="row">
                <span className="flex-1 text-ink-2">Contact</span>
                <span className="min-w-0 text-right font-semibold break-words">{d?.contact_name ?? "Not set"}{d?.contact_email ? <><br /><span className="font-normal text-ink-2">{d.contact_email}</span></> : null}</span>
              </div>
              <div className="row">
                <span className="flex-1 text-ink-2">Client login</span>
                <span className="min-w-0 text-right font-semibold break-words">
                  {(logins ?? []).length ? `${(logins ?? []).map((l) => l.full_name).join(", ")} (view only)` : "None"}
                  {viewer.can("users", true) ? <><br /><Link href={`/users/invite?role=client_viewer&client=${id}`} className="font-medium">Add a login</Link></> : null}
                </span>
              </div>
              <div className="row">
                <span className="flex-1 text-ink-2">Public results page</span>
                <span className="min-w-0 text-right font-semibold break-words">
                  {d?.public_page && d.public_slug ? <a href={`${env.appUrl}/r/${d.public_slug}`} target="_blank" rel="noreferrer">Open page</a> : "Off"}
                </span>
              </div>
            </div>
          </Panel>

          <Panel title="Agents">
            {team.map((a) => {
              const s = liveStatus(a, shifts, basics);
              // Only time worked for this client counts here.
              const mine = shifts.filter((x) => x.agent_id === a.id && x.client_id === id);
              const sum = (from: string) => hoursText(mine.filter((x) => x.business_date >= from).reduce((t, x) => t + x.worked_seconds, 0));
              return (
                <div key={a.id} className="tile flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-[1_1_150px]">
                    <span className="block text-[15px] font-semibold break-words">
                      {viewer.can("agents") ? <Link href={`/agents/${a.id}`}>{a.name}</Link> : a.name}
                    </span>
                    <span className="block text-[13px] text-ink-2">{sum(weekStart)} h this week, {sum(period.start)} h this cycle</span>
                    <span className={`${TONE_CLASS[s.tone]} mt-1 !text-[13px]`}>{s.label}</span>
                  </span>
                  {canAssign ? (
                    <form action={assignClient.bind(null, a.id, `/clients/${id}`)}>
                      <SubmitButton className="btn btn-secondary btn-sm" pending="Saving…">Take off</SubmitButton>
                    </form>
                  ) : null}
                </div>
              );
            })}
            {!team.length ? <Empty>No agents on this client yet.</Empty> : null}
            {canAssign && client.is_active && others.length ? (
              <form action={addToClient.bind(null, id)} className="flex flex-wrap items-end gap-3 px-1 pt-1">
                <div className="min-w-0 flex-[1_1_180px]">
                  <label htmlFor="agent_id" className="label">Add an agent</label>
                  <select id="agent_id" name="agent_id" required defaultValue="" className="field mt-2">
                    <option value="" disabled>Choose</option>
                    {others.map((a) => <option key={a.id} value={a.id}>{a.name}{a.clientName ? ` (moves from ${a.clientName})` : ""}</option>)}
                  </select>
                </div>
                <SubmitButton pending="Adding…">Add</SubmitButton>
              </form>
            ) : null}
            {canAssign ? <div className="hint px-1">An agent works for one client at a time. Hours count for this client from the day they are added.</div> : null}
          </Panel>

          <Panel title={`Onboarding, ${done} of ${(tasks ?? []).length}`}>
            {(tasks ?? []).map((t) => (
              <div key={t.id} className="tile flex items-center gap-3 px-4 py-2.5">
                <span className={`${t.is_done ? "status status-ok" : "status"} min-w-0 flex-1 !whitespace-normal !text-[15px] ${t.is_done ? "!text-ink" : ""}`}>{t.label}</span>
                {canEdit ? (
                  <>
                    <form action={toggleTask.bind(null, t.id, id, !t.is_done)}>
                      <button className="btn btn-secondary btn-sm !min-h-9" aria-label={`${t.is_done ? "Mark not done" : "Mark done"}: ${t.label}`}>{t.is_done ? "Undo" : "Done"}</button>
                    </form>
                    <form action={removeTask.bind(null, t.id, id)}>
                      <button className="btn btn-secondary btn-sm btn-danger !min-h-9 !px-3" aria-label={`Remove: ${t.label}`}>Remove</button>
                    </form>
                  </>
                ) : <span className="text-sm text-ink-2">{t.is_done ? "Done" : "To do"}</span>}
              </div>
            ))}
            {canEdit ? (
              <Reveal label="Add a step">
                <form action={addTask.bind(null, id)} className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-[1_1_200px]">
                    <label htmlFor="task-label" className="label">Step</label>
                    <input id="task-label" name="label" required maxLength={120} className="field" />
                  </div>
                  <SubmitButton pending="Adding…">Add</SubmitButton>
                </form>
              </Reveal>
            ) : null}
          </Panel>

          {viewer.can("reports") ? (
            <Panel title="Daily report" action={<Link href={`/reports/preview?client=${id}`} className="btn btn-secondary btn-sm">Preview</Link>}>
              <div className="tile px-4 py-3.5 text-[15px] leading-[1.5]">
                {schedule
                  ? `${schedule.is_on ? "Emailed" : "Switched off. Was emailed"} ${scheduleText(schedule).toLowerCase()} to ${schedule.recipients.join(", ")}.`
                  : "Not set up yet. Create it under Reports and it sends itself."}
                {" "}<Link href="/reports" className="font-medium">Reports</Link>
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
