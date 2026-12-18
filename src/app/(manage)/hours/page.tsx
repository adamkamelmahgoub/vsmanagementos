import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { formatWhen } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import { DAY_LABEL, dayState, worst, type DayKind, type DayState } from "@/lib/day-state";
import { addDays, isoWeekday, periodFor } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics, isScheduled, loadAbsences, loadAgents, loadShifts, shiftStarted, type ShiftRow } from "@/lib/team";
import { clockTime, dayLabel, dayShort, hoursText, rangeLabel } from "@/lib/time";
import { approveShift, approveWeek, unlockWeek } from "./actions";

export const metadata: Metadata = { title: "Hours" };

const PILL: Partial<Record<DayKind, string>> = {
  over: "bg-[rgba(245,165,36,.24)] text-[#633E00]",
  missing: "bg-[rgba(245,165,36,.24)] text-[#633E00]",
  not_in: "bg-[rgba(229,72,77,.16)] text-[#8A1C14]",
  missed: "bg-[rgba(229,72,77,.16)] text-[#8A1C14]",
  absent: "bg-[rgba(169,173,191,.3)] text-ink-3",
  working: "bg-[rgba(48,164,108,.18)] text-[#17603D]",
};
const STATUS_TONE: Partial<Record<DayKind, string>> = {
  over: "font-semibold text-[#633E00]", missing: "font-semibold text-[#633E00]",
  not_in: "font-semibold text-[#8A1C14]", missed: "font-semibold text-[#8A1C14]",
};

function cellText(s: DayState): string {
  if (s.kind === "ok" || s.kind === "over") return hoursText(s.seconds);
  if (s.kind === "working") return `${hoursText(s.seconds)} now`;
  if (s.kind === "missing") return "None";
  if (s.kind === "off" || s.kind === "upcoming") return "";
  return DAY_LABEL[s.kind];
}

export default async function HoursPage({ searchParams }: PageProps<"/hours">) {
  const viewer = await requireArea("hours");
  const basics = await getBasics();
  const { week, error, ok } = await searchParams;
  const thisWeek = addDays(basics.today, 1 - isoWeekday(basics.today));
  const weekStart = typeof week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(week) && isoWeekday(week) === 1 ? week : thisWeek;
  const weekEnd = addDays(weekStart, 6);
  const allDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const supabase = await createClient();
  const [agents, shifts, absences, { data: lock }, { data: pending }, { data: waitingRows }, { data: clientRows }] = await Promise.all([
    loadAgents(), loadShifts(weekStart, weekEnd), loadAbsences(weekStart, weekEnd),
    supabase.from("approved_weeks").select("week_start, approved_at, approved_by").eq("week_start", weekStart).maybeSingle(),
    supabase.from("time_corrections").select("id, agent_id, business_date, note, proposed_in, proposed_out, created_at")
      .eq("status", "pending").order("created_at"),
    // Closed shifts no manager has approved yet, whatever week is on screen.
    supabase.from("shift_hours").select("*").is("approved_at", null).not("clock_out", "is", null).eq("missed_clock_out", false)
      .gte("business_date", addDays(basics.today, -21)).order("clock_in").limit(40),
    supabase.from("clients").select("id, name"),
  ]);
  const waiting = (waitingRows ?? []) as ShiftRow[];
  const clientName = new Map((clientRows ?? []).map((c) => [c.id, c.name]));

  const canEdit = viewer.can("hours", true);
  const canApprove = canEdit && (viewer.role === "owner" || viewer.role === "manager");
  const locked = !!lock;
  const nameOf = new Map(agents.map((a) => [a.id, a.name]));

  // Show company workdays, plus any other day someone is scheduled or has time on.
  const days = allDays.filter((d) =>
    basics.rule.workdays.includes(isoWeekday(d)) || agents.some((a) => isScheduled(a, d)) || shifts.some((s) => s.business_date === d));

  const rows = agents
    .filter((a) => a.status !== "removed" || shifts.some((s) => s.agent_id === a.id))
    .map((a) => {
      const cells = days.map((date) => ({
        date,
        state: dayState({
          date, today: basics.today, shifts: shifts.filter((s) => s.agent_id === a.id && s.business_date === date),
          absent: absences.has(`${a.id}:${date}`), scheduled: a.status === "active" && isScheduled(a, date),
          limitHours: a.limitHours, shiftStarted: shiftStarted(a, basics),
        }),
      }));
      return { agent: a, cells, total: cells.reduce((t, c) => t + c.state.seconds, 0), status: worst(cells.map((c) => c.state.kind)) };
    });

  const period = periodFor(weekStart > basics.today ? basics.today : weekStart, basics.rule);
  const ended = weekEnd < basics.today;
  const { data: approver } = lock?.approved_by
    ? await supabase.from("profiles").select("full_name").eq("id", lock.approved_by).maybeSingle()
    : { data: null };

  return (
    <>
      <PageHeader
        title="Hours"
        subtitle={`${weekStart === thisWeek ? "This week" : `Week of ${dayLabel(weekStart)}`}, pay period ${rangeLabel(period.start, period.end)}`}
      >
        <Link href={`/hours?week=${addDays(weekStart, -7)}`} className="btn btn-secondary">Earlier</Link>
        {weekStart < thisWeek ? <Link href={`/hours?week=${addDays(weekStart, 7)}`} className="btn btn-secondary">Later</Link> : null}
        {weekStart !== thisWeek ? <Link href="/hours" className="btn btn-secondary">This week</Link> : null}
      </PageHeader>

      {typeof error === "string" ? <div className="notice notice-bad" role="alert">{error}</div> : null}
      {typeof ok === "string" ? <div className="notice notice-ok" role="status">{ok}</div> : null}

      {waiting.length ? (
        <div className="glass flex flex-col gap-2.5 p-[22px]">
          <div className="mx-1 mb-1">
            <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Shifts to approve</h2>
            <div className="hint mt-1">A client&apos;s report goes out as soon as all of its shifts for the day are closed and approved.</div>
          </div>
          {waiting.map((s) => (
            <div key={s.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
              <div className="min-w-0 flex-[3_1_240px]">
                <div className="text-[15px] font-semibold break-words">
                  {nameOf.get(s.agent_id) ?? "Agent"}, {dayLabel(s.business_date)}
                </div>
                <div className="mt-0.5 text-sm leading-[1.4] text-ink-2 break-words">
                  {clockTime(s.clock_in, basics.timeZone)} to {clockTime(s.clock_out!, basics.timeZone)}, {hoursText(Number(s.worked_seconds))} worked
                  {s.client_id ? `, ${clientName.get(s.client_id) ?? "client"}` : ", no client"}
                </div>
              </div>
              <div className="flex max-w-full flex-initial flex-wrap gap-2">
                {canEdit ? <Link href={`/hours/fix?agent=${s.agent_id}&date=${s.business_date}`} className="btn btn-secondary btn-sm">Fix</Link> : null}
                {canApprove ? (
                  <form action={approveShift.bind(null, s.id, weekStart)}>
                    <SubmitButton className="btn btn-primary btn-sm" pending="Approving…">Approve</SubmitButton>
                  </form>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {(pending ?? []).length ? (
        <div className="glass flex flex-col gap-2.5 p-[22px]">
          <h2 className="mx-1 mt-0 mb-1 text-xl font-semibold tracking-[-0.01em]">Fix requests</h2>
          {(pending ?? []).map((r) => (
            <div key={r.id} className="tile flex flex-wrap items-center gap-3.5 px-4 py-3.5">
              <div className="min-w-0 flex-[3_1_240px]">
                <div className="text-[15px] font-semibold">{nameOf.get(r.agent_id) ?? "Agent"}, {dayLabel(r.business_date)}</div>
                <div className="mt-0.5 text-sm leading-[1.4] text-ink-2 break-words">
                  {r.note}
                  {r.proposed_in ? ` (says ${clockTime(r.proposed_in, basics.timeZone)}${r.proposed_out ? ` to ${clockTime(r.proposed_out, basics.timeZone)}` : ""})` : ""}
                </div>
              </div>
              {canEdit ? (
                <Link href={`/hours/fix?agent=${r.agent_id}&date=${r.business_date}&request=${r.id}`} className="btn btn-secondary btn-sm">Review</Link>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="glass overflow-x-auto px-3.5 pt-2.5 pb-1.5">
        <table className="w-full min-w-[640px] border-separate border-spacing-0">
          <thead>
            <tr className="text-left text-[13px] font-medium text-ink-2">
              <th scope="col" className="w-[26%] border-b border-line px-3.5 py-4 font-medium">Agent</th>
              {days.map((d) => (
                <th key={d} scope="col" className={`border-b border-line px-3.5 py-4 font-medium ${d === basics.today ? "text-ink" : ""}`}>{dayShort(d)}</th>
              ))}
              <th scope="col" className="border-b border-line px-3.5 py-4 font-medium">Total</th>
              <th scope="col" className="border-b border-line px-3.5 py-4 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ agent: a, cells, total, status }) => (
              <tr key={a.id} className="text-[15px] [&:last-child>*]:border-b-0">
                <th scope="row" className="border-b border-line px-3.5 py-4 text-left font-semibold">
                  {viewer.can("agents") ? <Link href={`/agents/${a.id}`} className="no-underline">{a.name}</Link> : a.name}
                </th>
                {cells.map(({ date, state }) => {
                  const text = cellText(state);
                  const body = PILL[state.kind]
                    ? <span className={`inline-block rounded-full px-[11px] py-[5px] text-sm font-semibold whitespace-nowrap ${PILL[state.kind]}`}>{text}</span>
                    : text;
                  const editable = canEdit && !locked && date <= basics.today && state.kind !== "working";
                  return (
                    <td key={date} className="border-b border-line px-3.5 py-4">
                      {editable ? (
                        <Link
                          href={`/hours/fix?agent=${a.id}&date=${date}`} className="-m-2 inline-block min-h-6 min-w-8 rounded-xl p-2 no-underline hover:bg-white/60"
                          aria-label={`${a.name}, ${dayLabel(date)}: ${text || "no hours"}. Fix this entry`}
                        >
                          {body || <span aria-hidden="true" className="text-idle">·</span>}
                        </Link>
                      ) : body}
                    </td>
                  );
                })}
                <td className="border-b border-line px-3.5 py-4 font-semibold">{hoursText(total)}</td>
                <td className={`border-b border-line px-3.5 py-4 ${STATUS_TONE[status] ?? "text-ink-2"}`}>{DAY_LABEL[status] || "OK"}</td>
              </tr>
            ))}
            {!rows.length ? (
              <tr><td colSpan={days.length + 3} className="px-3.5 py-5 text-[15px] text-ink-3">No agents to show yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {locked ? (
          <>
            <span className="status status-ok !text-[15px]">
              Approved and locked{approver ? ` by ${approver.full_name}` : ""}, {formatWhen(lock!.approved_at, basics.timeZone)}
            </span>
            {viewer.role === "owner" ? (
              <form action={unlockWeek.bind(null, weekStart)}>
                <SubmitButton className="btn btn-secondary" pending="Unlocking…">Unlock week</SubmitButton>
              </form>
            ) : null}
          </>
        ) : (
          <>
            {canApprove && ended ? (
              <form action={approveWeek.bind(null, weekStart)}>
                <SubmitButton pending="Approving…">Approve week</SubmitButton>
              </form>
            ) : null}
            <span className="hint">
              {canEdit ? "Fix an entry: select any day in the grid. " : ""}
              {canApprove ? (ended ? "Approving locks the week." : "The week can be approved once it has ended.") : ""}
            </span>
          </>
        )}
      </div>
    </>
  );
}
