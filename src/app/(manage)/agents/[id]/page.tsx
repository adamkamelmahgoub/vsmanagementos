import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { SubmitButton } from "@/components/form-bits";
import { ComingShifts } from "@/components/coming-shifts";
import { ClientSelect } from "@/components/client-select";
import { InviteNotice } from "@/components/invite-notice";
import { PageHeader } from "@/components/page-header";
import { Flash, Stat, Stats } from "@/components/ui";
import { formatWhen } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import { DAY_LABEL, dayState, type DayKind } from "@/lib/day-state";
import { liveStatus, TONE_CLASS } from "@/lib/live-status";
import { timeLeft, usualDay } from "@/lib/outlook";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { currentPeriod, getBasics, isScheduled, loadAbsences, loadAgents, loadClientOptions, loadPay, loadShifts, shiftStarted, shiftText } from "@/lib/team";
import { clockTime, dayLabel, hoursText, money, rangeLabel, toHours } from "@/lib/time";
import { resendInvite } from "../../users/actions";
import { setLogin } from "../actions";
import { NoteForm } from "./note-form";

export const metadata: Metadata = { title: "Agent" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DOT: Record<DayKind, string> = {
  ok: "status-ok", working: "status-ok", over: "status-warn", missing: "status-warn",
  missed: "status-bad", not_in: "status-bad", absent: "", off: "", upcoming: "",
};

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-t border-line py-[13px] text-[15px]">
      <span className="text-ink-2">{label}</span>
      <span className="text-right font-semibold break-words">{children}</span>
    </div>
  );
}

export default async function AgentPage({ params, searchParams }: PageProps<"/agents/[id]">) {
  const viewer = await requireArea("agents");
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();

  const basics = await getBasics();
  const period = currentPeriod(basics);
  const [[agent], absences, supabase] = await Promise.all([
    loadAgents({ id, includeRemoved: true }), loadAbsences(period.start, addDays(period.end, 7), id), createClient(),
  ]);
  if (!agent) notFound();
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const lastStart = addDays(period.start, -basics.rule.days);
  // The last cycle is read too: it holds the start of this week and the days a usual day is worked out from.
  const [shifts, pay, lastPay, clients, { data: notes }, { data: lead }] = await Promise.all([
    loadShifts(lastStart, period.end, id),
    agent.payVisible ? loadPay(period.start) : null,
    agent.payVisible ? loadPay(lastStart) : null,
    viewer.can("agents", true) ? loadClientOptions() : [],
    supabase.from("agent_notes").select("id, body, created_at, author:profiles(full_name)").eq("agent_id", id)
      .order("created_at", { ascending: false }).limit(30),
    agent.teamLeadId
      ? supabase.from("profiles").select("full_name").eq("id", agent.teamLeadId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const canEdit = viewer.can("agents", true);
  const canPay = viewer.can("payroll", true);
  const status = liveStatus(agent, shifts, basics);
  const inPeriod = shifts.filter((s) => s.business_date >= period.start);
  const periodSeconds = inPeriod.reduce((t, s) => t + s.worked_seconds, 0);
  const todaySeconds = shifts.filter((s) => s.business_date === basics.today).reduce((t, s) => t + s.worked_seconds, 0);

  const weekSeconds = shifts.filter((s) => s.business_date >= weekStart).reduce((t, s) => t + s.worked_seconds, 0);
  const earned = pay?.get(id)?.total ?? null;
  const last = lastPay?.get(id);
  const usual = usualDay(agent, shifts, basics.today);
  const left = timeLeft({
    agent, shifts: inPeriod, usual, today: basics.today, end: period.end, isOff: (d) => absences.has(`${id}:${d}`),
  });

  const days = Array.from({ length: basics.rule.days }, (_, i) => addDays(period.start, i))
    .filter((d) => d <= basics.today)
    .reverse()
    .map((date) => {
      const list = inPeriod.filter((s) => s.business_date === date);
      const state = dayState({
        date, today: basics.today, shifts: list, absent: absences.has(`${id}:${date}`),
        scheduled: isScheduled(agent, date), limitHours: agent.limitHours, shiftStarted: shiftStarted(agent, basics),
      });
      const times = list.map((s) => `${clockTime(s.clock_in, basics.timeZone)} to ${s.clock_out && !s.missed_clock_out ? clockTime(s.clock_out, basics.timeZone) : "?"}`).join(", ");
      const text = state.kind === "ok" ? `${hoursText(state.seconds)} h`
        : state.kind === "over" || state.kind === "working" ? `${hoursText(state.seconds)} h, ${DAY_LABEL[state.kind].toLowerCase()}`
        : DAY_LABEL[state.kind];
      return { date, state, times, text };
    })
    .filter((d) => d.state.kind !== "off" && d.state.kind !== "upcoming");

  return (
    <>
      <PageHeader title={agent.name} subtitle="Agents" />
      <Link href="/agents" className="btn btn-secondary self-start">Back to agents</Link>
      <InviteNotice invited={query.invited} email={agent.email} />
      <Flash params={query} />

      <Stats>
        <Stat label="Today" value={hoursText(todaySeconds)} unit="h" sub={status.label} />
        <Stat label="This week" value={hoursText(weekSeconds)} unit="h" sub={`Since ${dayLabel(weekStart)}`} />
        <Stat label="This cycle" value={hoursText(periodSeconds)} unit="h" sub={rangeLabel(period.start, period.end)} />
        {agent.payVisible && earned !== null ? (
          <>
            <Stat label="Earned so far" value={agent.rate === null ? "No rate" : money(earned)} unit={agent.rate === null ? undefined : "EGP"} sub="This cycle, with bonuses and deductions" />
            <Stat
              label="Expected pay" value={agent.rate === null || left === null ? "Not known yet" : money(Math.round(earned + toHours(left) * agent.rate))}
              unit={agent.rate === null || left === null ? undefined : "EGP"}
              sub={agent.rate === null ? "Set an hourly rate first" : left === null ? "Set their shift times to see this" : `By ${dayLabel(period.end)}, with every planned shift worked`}
            />
            {last && (last.total !== 0 || last.status !== "to_check") ? (
              <Stat label="Last cycle" value={money(last.total)} unit="EGP" sub={last.status === "paid" ? `Paid${last.paid_on ? ` ${dayLabel(last.paid_on)}` : ""}` : "Not paid yet"} />
            ) : null}
          </>
        ) : null}
      </Stats>

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="glass flex min-w-0 flex-[1_1_300px] flex-col p-6">
          <div className="flex items-center gap-3.5 pb-4">
            <Avatar name={agent.name} id={agent.id} size={62} />
            <div>
              <div className="text-[15px] text-ink-2">{agent.clientName ?? "No client yet"}</div>
              <div className={`${TONE_CLASS[status.tone]} mt-1 font-medium`}>{status.label}</div>
            </div>
          </div>
          {canEdit && agent.status !== "removed" ? (
            <div className="flex flex-col gap-2 border-t border-line py-[13px]">
              <span className="text-[15px] text-ink-2">Client</span>
              <ClientSelect agent={agent} clientId={agent.clientId} clients={clients} back={`/agents/${agent.id}`} />
            </div>
          ) : null}
          {agent.payVisible ? <Line label="Hourly rate">{agent.rate === null ? "Not set" : `${money(agent.rate)} EGP`}</Line> : null}
          <Line label="Daily limit">{agent.limitHours} hours{agent.ownLimit === null ? " (default)" : ""}</Line>
          <Line label="Shift">{shiftText(agent) ?? "Not set"}</Line>
          <Line label="Shift days">{agent.shiftDays.length ? agent.shiftDays.map((d) => DAYS[d - 1]).join(", ") : "None"}</Line>
          {lead ? <Line label="Team lead">{lead.full_name}</Line> : null}
          <Line label="Phone">{agent.phone ?? "Not set"}</Line>
          <Line label="Email">{agent.email}</Line>
          {agent.payVisible ? <Line label="Paid by">{agent.payoutMethod ?? "Not set"}</Line> : null}
          <Line label="App login">{agent.status === "active" ? (agent.hasLoggedIn ? "On" : "Invited, not logged in yet") : agent.status === "paused" ? "Off" : "Removed"}</Line>
          {canEdit || canPay ? (
            <div className="flex flex-wrap gap-2.5 pt-3">
              {canEdit ? <Link href={`/agents/${agent.id}/edit`} className="btn btn-secondary">Edit shift and daily limit</Link> : null}
              {canPay ? <Link href={`/agents/${agent.id}/edit#pay`} className="btn btn-secondary">Change rate</Link> : null}
              {canEdit && viewer.role !== "team_lead" && agent.status === "active" && !agent.hasLoggedIn ? (
                <form action={resendInvite.bind(null, agent.id, "agents")}>
                  <SubmitButton className="btn btn-secondary" pending="Sending…">Send invite again</SubmitButton>
                </form>
              ) : null}
              {canEdit && agent.status !== "removed" ? (
                <form action={setLogin.bind(null, agent.id, agent.status !== "active")}>
                  <SubmitButton className="btn btn-secondary" pending="Saving…">
                    {agent.status === "active" ? "Turn off login" : "Turn on login"}
                  </SubmitButton>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-[2_1_400px] flex-col gap-[18px]">
          <div className="glass flex flex-col gap-1 p-[22px]">
            <div className="mx-1 flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Coming shifts</h2>
              {viewer.can("hours") ? <Link href="/schedule" className="btn btn-secondary btn-sm">{canEdit || viewer.can("hours", true) ? "Add or take away shifts" : "Open Schedule"}</Link> : null}
            </div>
            <div className="px-1"><ComingShifts agent={agent} today={basics.today} absent={(d) => absences.has(`${id}:${d}`)} /></div>
          </div>

          <div className="glass flex flex-col gap-2.5 p-[22px]">
            <h2 className="mx-1 mt-0 mb-1 text-xl font-semibold tracking-[-0.01em]">Day by day</h2>
            {days.length ? days.map((d) => (
              <div key={d.date} className="tile flex items-center justify-between gap-3 px-4 py-3.5 text-[15px]">
                <span>
                  {dayLabel(d.date)}
                  {d.times ? <span className="block text-[13px] text-ink-2">{d.times}</span> : null}
                </span>
                <span className={`status ${DOT[d.state.kind]} !text-[15px] font-semibold !text-ink`}>{d.text}</span>
              </div>
            )) : <div className="tile px-4 py-3.5 text-[15px] text-ink-3">Nothing recorded this period yet.</div>}
            {viewer.can("hours") ? <div><Link href="/hours" className="btn btn-secondary btn-sm">Open Hours</Link></div> : null}
          </div>

          <div className="glass flex flex-col gap-3 p-[22px]">
            <h2 className="mx-1 mt-0 mb-1 text-xl font-semibold tracking-[-0.01em]">Notes</h2>
            <div className="hint mx-1">Only management sees these. The agent does not.</div>
            {(notes ?? []).map((n) => {
              const author = n.author as { full_name: string } | { full_name: string }[] | null;
              return (
                <div key={n.id} className="tile px-4 py-3 text-[15px]">
                  <div className="leading-[1.45] whitespace-pre-wrap">{n.body}</div>
                  <div className="mt-1 text-[13px] text-ink-2">
                    {(Array.isArray(author) ? author[0]?.full_name : author?.full_name) ?? "Someone"}, {formatWhen(n.created_at, basics.timeZone)}
                  </div>
                </div>
              );
            })}
            {canEdit ? <NoteForm id={agent.id} /> : null}
          </div>
        </div>
      </div>
    </>
  );
}
