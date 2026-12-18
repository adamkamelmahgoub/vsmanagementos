import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Reveal, Stat, Stats } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { field, finish, numberField } from "@/lib/flash";
import { formatValue, metricValues, type Metric } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics, loadAgents, loadShifts, type Agent } from "@/lib/team";
import { dayLabel, hoursText } from "@/lib/time";
import { revalidatePath } from "next/cache";

export const metadata: Metadata = { title: "Activity" };

/** A manager corrects the day's total of one number for one agent. Kept in the history like any entry. */
async function correct(date: string, form: FormData): Promise<void> {
  "use server";
  await requireArea("activity", true);
  const total = numberField(form, "total");
  const back = `/activity?date=${date}`;
  if (total === null || total < 0) finish(back, "Enter a number of zero or more.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("enter_metric", {
    p_metric: field(form, "metric"), p_agent: field(form, "agent"), p_date: date, p_total: total, p_dims: {}, p_note: field(form, "note") || "Corrected by a manager",
  });
  revalidatePath("/activity");
  finish(back, error?.message, "Corrected.");
}

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const viewer = await requireArea("activity");
  const params = await searchParams;
  const basics = await getBasics();
  const date = typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date <= basics.today ? params.date : basics.today;
  const isToday = date === basics.today;
  const supabase = await createClient();

  const [agents, shifts, metrics, sums, { data: last }] = await Promise.all([
    loadAgents(), loadShifts(addDays(date, -1), date), loadMetrics(), loadSums(date, date),
    supabase.rpc("last_entries", { p_date: date }),
  ]);
  const lastAt = new Map(((last ?? []) as { agent_id: string; last_at: string }[]).map((r) => [r.agent_id, Date.parse(r.last_at)]));
  const now = basics.nowMs;
  const canEdit = viewer.can("activity", true);

  const rowFor = (a: Agent) => {
    const mine = shifts.filter((s) => s.agent_id === a.id);
    const open = mine.find((s) => s.clock_out === null);
    const day = mine.filter((s) => s.business_date === date);
    const seconds = day.reduce((t, s) => t + s.worked_seconds, 0);
    let idle: { text: string; tone: string } = { text: day.length ? "Done for the day" : "Not in", tone: "status" };
    if (!isToday) idle = { text: day.length ? "" : "No hours", tone: "status" };
    else if (open?.on_break) idle = { text: "On a break", tone: "status status-warn" };
    else if (open) {
      const since = Math.max(lastAt.get(a.id) ?? 0, Date.parse(open.clock_in));
      const minutes = Math.floor((now - since) / 60000);
      idle = minutes >= basics.idleMinutes
        ? { text: `Idle ${minutes >= 120 ? `${Math.floor(minutes / 60)} h` : `${minutes} min`}`, tone: "status status-bad" }
        : { text: "Active", tone: "status status-ok" };
    }
    return { agent: a, seconds, idle, values: metricValues(metrics, sums.filter((e) => e.agent_id === a.id)) };
  };

  const active = agents.filter((a) => a.status === "active");
  const groups = new Map<string, { title: string; cols: Metric[]; rows: ReturnType<typeof rowFor>[] }>();
  for (const a of active) {
    const id = a.clientId ?? "none";
    if (!groups.has(id)) {
      groups.set(id, {
        title: a.clientName ?? "No client yet",
        cols: metrics.filter((m) => m.show_agent && m.scope !== "agent" && (m.scope === "company" || m.client_id === a.clientId)),
        rows: [],
      });
    }
    groups.get(id)!.rows.push(rowFor(a));
  }
  const all = [...groups.values()].flatMap((g) => g.rows);
  const idleNow = all.filter((r) => r.idle.text.startsWith("Idle"));

  return (
    <>
      <PageHeader title="Activity" subtitle={isToday ? "Today" : dayLabel(date)}>
        <Link href={`/activity?date=${addDays(date, -1)}`} className="btn btn-secondary">Earlier</Link>
        {!isToday ? <Link href={`/activity?date=${addDays(date, 1)}`} className="btn btn-secondary">Later</Link> : null}
        {!isToday ? <Link href="/activity" className="btn btn-secondary">Today</Link> : null}
      </PageHeader>
      <Flash params={params} />

      <Stats>
        <Stat label="Hours" value={hoursText(all.reduce((t, r) => t + r.seconds, 0))} sub={`${all.filter((r) => r.seconds > 0).length} of ${all.length} agents`} />
        {isToday ? <Stat label="Idle now" value={idleNow.length} sub={idleNow.length ? idleNow.map((r) => r.agent.name.split(" ")[0]).join(", ") : `Nobody past ${basics.idleMinutes} minutes without an entry`} /> : null}
      </Stats>

      {[...groups.entries()].map(([id, g]) => (
        <Panel key={id} title={g.title}>
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[520px] border-separate border-spacing-0">
              <thead>
                <tr className="text-left text-[13px] text-ink-2">
                  <th scope="col" className="border-b border-line px-3 py-3 font-medium">Agent</th>
                  {g.cols.map((m) => <th key={m.id} scope="col" className="border-b border-line px-3 py-3 text-right font-medium">{m.name}</th>)}
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Hours</th>
                  <th scope="col" className="border-b border-line px-3 py-3 font-medium">{isToday ? "Now" : "Day"}</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.agent.id} className="text-[15px] [&:last-child>*]:border-b-0">
                    <th scope="row" className="border-b border-line px-3 py-3.5 text-left font-semibold">
                      {viewer.can("agents") ? <Link href={`/agents/${r.agent.id}`} className="no-underline">{r.agent.name}</Link> : r.agent.name}
                    </th>
                    {g.cols.map((m) => <td key={m.id} className="border-b border-line px-3 py-3.5 text-right tabular-nums">{formatValue(m.kind, r.values.get(m.id))}</td>)}
                    <td className="border-b border-line px-3 py-3.5 text-right font-semibold tabular-nums">{hoursText(r.seconds)}</td>
                    <td className="border-b border-line px-3 py-3.5">{r.idle.text ? <span className={r.idle.tone}>{r.idle.text}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!g.cols.length ? <div className="hint mx-1">Nothing is tracked for this client yet. Add what agents should log under Metrics.</div> : null}
          {canEdit && g.cols.some((m) => m.fill === "agent" && !m.dimensions.length) ? (
            <Reveal label="Correct a number">
              <form action={correct.bind(null, date)} className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-[2_1_170px]">
                  <label htmlFor={`a-${id}`} className="label">Agent</label>
                  <select id={`a-${id}`} name="agent" required defaultValue="" className="field">
                    <option value="" disabled>Choose</option>
                    {g.rows.map((r) => <option key={r.agent.id} value={r.agent.id}>{r.agent.name}</option>)}
                  </select>
                </div>
                <div className="min-w-0 flex-[2_1_170px]">
                  <label htmlFor={`m-${id}`} className="label">Number</label>
                  <select id={`m-${id}`} name="metric" required defaultValue="" className="field">
                    <option value="" disabled>Choose</option>
                    {g.cols.filter((m) => m.fill === "agent" && !m.dimensions.length).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div className="min-w-0 flex-[1_1_120px]">
                  <label htmlFor={`t-${id}`} className="label">Right total</label>
                  <input id={`t-${id}`} name="total" type="number" inputMode="decimal" min={0} step="any" required className="field" />
                </div>
                <div className="min-w-0 flex-[2_1_180px]">
                  <label htmlFor={`n-${id}`} className="label">Why (optional)</label>
                  <input id={`n-${id}`} name="note" maxLength={200} className="field" />
                </div>
                <SubmitButton>Save</SubmitButton>
              </form>
            </Reveal>
          ) : null}
        </Panel>
      ))}
      {!groups.size ? <Panel><Empty>No agents to show yet.</Empty></Panel> : null}
    </>
  );
}
