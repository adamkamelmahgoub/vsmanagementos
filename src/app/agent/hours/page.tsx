import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/lib/auth";
import { addDays } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { currentPeriod, getBasics, loadAbsences, loadShifts } from "@/lib/team";
import { clockTime, dayLabel, hoursText, rangeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Hours" };

export default async function AgentHours({ searchParams }: PageProps<"/agent/hours">) {
  const viewer = await requireViewer();
  const { asked } = await searchParams;
  const basics = await getBasics();
  const tz = basics.timeZone;
  const period = currentPeriod(basics);
  const supabase = await createClient();
  const [shifts, absences, { data: requests }] = await Promise.all([
    loadShifts(period.start, period.end, viewer.id), loadAbsences(period.start, period.end, viewer.id),
    supabase.from("time_corrections").select("id, business_date, note, status, decision_note, created_at")
      .eq("requested_by", viewer.id).gte("business_date", period.start).order("created_at", { ascending: false }),
  ]);

  const days = Array.from({ length: basics.rule.days }, (_, i) => addDays(period.start, i))
    .filter((d) => d <= basics.today)
    .reverse()
    .map((date) => {
      const list = shifts.filter((s) => s.business_date === date);
      const seconds = list.reduce((t, s) => t + s.worked_seconds, 0);
      const breaks = Math.round(list.reduce((t, s) => t + s.break_seconds, 0) / 60);
      const parts = list.map((s) =>
        s.missed_clock_out ? `In ${clockTime(s.clock_in, tz)}, no clock-out`
        : s.clock_out ? `${clockTime(s.clock_in, tz)} to ${clockTime(s.clock_out, tz)}`
        : `In ${clockTime(s.clock_in, tz)}, still working`);
      if (breaks) parts.push(`${breaks} min break`);
      return { date, list, seconds, text: parts.join(", "), absent: absences.has(`${viewer.id}:${date}`) };
    })
    .filter((d) => d.list.length || d.absent);
  const total = shifts.reduce((t, s) => t + s.worked_seconds, 0);

  return (
    <>
      <div className="px-1 pt-4">
        <div className="text-[15px] font-medium text-ink-2">{rangeLabel(period.start, period.end)}</div>
        <h1 className="mt-0.5 mb-0 text-[32px] font-bold tracking-[-0.025em]">My hours</h1>
      </div>
      {asked ? <div className="notice notice-ok" role="status">Sent. A manager will look at it.</div> : null}

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[2_1_340px] flex-col gap-4">
          <div className="glass !rounded-[26px] px-[22px] py-1">
            {days.map((d) => (
              <div key={d.date} className="row !flex-nowrap justify-between !py-[15px] text-base">
                <div className="min-w-0">
                  <div className="font-semibold">{dayLabel(d.date)}</div>
                  <div className="text-sm text-ink-2">{d.absent && !d.list.length ? "Marked absent" : d.text}</div>
                </div>
                <div className="flex-none text-lg font-semibold">{hoursText(d.seconds)} h</div>
              </div>
            ))}
            {!days.length ? <div className="py-4 text-base text-ink-2">No hours yet this period. They show here after you clock in.</div> : null}
          </div>
          <div className="glass flex items-center justify-between !rounded-[26px] px-[22px] py-[18px]">
            <div className="text-base text-ink-2">Total so far</div>
            <div className="text-2xl font-semibold tracking-[-0.02em]">{hoursText(total)} h</div>
          </div>
          <Link href="/agent/hours/fix" className="btn btn-secondary !min-h-[50px] !text-base">Ask for a fix</Link>
          <div className="hint text-center">Breaks are not paid. Your hours are recorded by the clock and cannot be edited here.</div>
        </div>

        {(requests ?? []).length ? (
          <div className="glass min-w-0 flex-[1_1_300px] !rounded-[26px] px-[22px] py-4">
            <h2 className="mt-0 mb-1 text-lg font-semibold">Your fix requests</h2>
            {(requests ?? []).map((r) => (
              <div key={r.id} className="border-b border-line py-3 last:border-b-0">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[15px] font-semibold">{dayLabel(r.business_date)}</span>
                  <span className={`status ${r.status === "approved" ? "status-ok" : r.status === "declined" ? "status-bad" : "status-warn"}`}>
                    {r.status === "approved" ? "Fixed" : r.status === "declined" ? "Declined" : "Waiting"}
                  </span>
                </div>
                <div className="mt-0.5 text-sm leading-[1.4] text-ink-2 break-words">{r.note}</div>
                {r.decision_note ? <div className="mt-0.5 text-sm leading-[1.4] break-words">Reply: {r.decision_note}</div> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
