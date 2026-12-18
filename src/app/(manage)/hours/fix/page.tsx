import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { formatWhen } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics, loadAbsences, loadAgents, loadShifts } from "@/lib/team";
import { clockTime, dayLabel, hoursText } from "@/lib/time";
import { FixForm } from "./fix-form";

export const metadata: Metadata = { title: "Fix an entry" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FixPage({ searchParams }: PageProps<"/hours/fix">) {
  await requireArea("hours", true);
  const { agent: agentId, date, request } = await searchParams;
  if (typeof agentId !== "string" || !UUID.test(agentId) || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const requestId = typeof request === "string" && UUID.test(request) ? request : "";

  const basics = await getBasics();
  const supabase = await createClient();
  const [[agent], shifts, absences, { data: lock }, { data: history }] = await Promise.all([
    loadAgents({ id: agentId, includeRemoved: true }), loadShifts(date, date, agentId), loadAbsences(date, date, agentId),
    supabase.from("approved_weeks").select("week_start").eq("week_start", addDays(date, 1 - isoWeekday(date))).maybeSingle(),
    supabase.from("time_corrections")
      .select("id, note, status, proposed_in, proposed_out, decision_note, created_at, requested_by, decided_by")
      .eq("agent_id", agentId).eq("business_date", date).order("created_at", { ascending: false }),
  ]);
  if (!agent) notFound();

  const back = `/hours?week=${addDays(date, 1 - isoWeekday(date))}`;
  const tz = basics.timeZone;
  const open = shifts.find((s) => s.clock_out === null);
  const first = shifts[0];
  const last = shifts[shifts.length - 1];
  const asked = (history ?? []).find((h) => h.id === requestId && h.status === "pending");
  const breakMinutes = Math.round(shifts.reduce((t, s) => t + s.break_seconds, 0) / 60);

  // Start from the agent's proposed times when answering a request, otherwise from what is recorded.
  const startIn = asked?.proposed_in ? clockTime(asked.proposed_in, tz) : first ? clockTime(first.clock_in, tz) : agent.shiftStart ?? "";
  const startOut = asked?.proposed_out ? clockTime(asked.proposed_out, tz)
    : last?.clock_out && !last.missed_clock_out ? clockTime(last.clock_out, tz) : agent.shiftEnd ?? "";

  return (
    <>
      <PageHeader title={`${agent.name}, ${dayLabel(date)}`} subtitle="Fix an entry">
        <Link href={back} className="btn btn-secondary">Back to Hours</Link>
      </PageHeader>

      <div className="flex max-w-[760px] flex-col gap-[18px]">
        <div className="glass flex flex-col gap-2.5 p-[22px]">
          <h2 className="mx-1 mt-0 mb-1 text-xl font-semibold tracking-[-0.01em]">Recorded now</h2>
          {shifts.map((s) => (
            <div key={s.id} className="tile flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-[15px]">
              <span>
                {clockTime(s.clock_in, tz)} to {s.missed_clock_out ? "no clock-out" : s.clock_out ? clockTime(s.clock_out, tz) : "still working"}
                <span className="block text-[13px] text-ink-2">
                  {s.source === "manual" ? "Entered by a manager" : "From the clock"}
                  {s.break_seconds ? `, ${Math.round(s.break_seconds / 60)} min break` : ""}
                </span>
              </span>
              <span className="font-semibold">{hoursText(s.worked_seconds)} h</span>
            </div>
          ))}
          {!shifts.length ? (
            <div className="tile px-4 py-3.5 text-[15px] text-ink-3">{absences.size ? "Marked absent." : "Nothing recorded for this day."}</div>
          ) : null}
          {shifts.some((s) => s.missed_clock_out) ? (
            <div className="notice">The agent never clocked out, so this day counts as zero hours until the real times are entered.</div>
          ) : null}
        </div>

        {asked ? (
          <div className="notice">
            <strong>{agent.name} asked for a fix:</strong> {asked.note}
            {asked.proposed_in ? ` They say they worked ${clockTime(asked.proposed_in, tz)}${asked.proposed_out ? ` to ${clockTime(asked.proposed_out, tz)}` : ""}.` : ""}
          </div>
        ) : null}

        {lock ? (
          <div className="notice">This week is approved and locked. The owner can unlock it from Hours.</div>
        ) : open ? (
          <div className="notice">{agent.name} is clocked in right now. Correct the day after they clock out.</div>
        ) : date > basics.today ? (
          <div className="notice">This day has not happened yet.</div>
        ) : (
          <FixForm
            agent={agent.id} date={date} request={asked ? requestId : ""} back={back}
            clockIn={startIn} clockOut={startOut} breakMinutes={breakMinutes ? String(breakMinutes) : ""}
            hasHours={shifts.length > 0} absent={absences.size > 0}
          />
        )}

        {(history ?? []).length ? (
          <div className="glass flex flex-col gap-1 px-6 py-4">
            <h2 className="mt-1 mb-1 text-xl font-semibold tracking-[-0.01em]">Changes to this day</h2>
            {(history ?? []).map((h) => (
              <div key={h.id} className="border-b border-line py-2.5 last:border-b-0">
                <div className="text-[15px] leading-[1.4] break-words">
                  {h.requested_by === agent.id ? "Agent asked: " : "Correction: "}{h.note}
                  {h.requested_by === agent.id && h.status !== "pending" ? ` (${h.status}${h.decision_note ? `: ${h.decision_note}` : ""})` : ""}
                  {h.status === "pending" ? " (waiting)" : ""}
                </div>
                <div className="text-[13px] text-ink-2">{formatWhen(h.created_at, tz)}</div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
