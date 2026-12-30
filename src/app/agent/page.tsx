import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { requireViewer } from "@/lib/auth";
import { addDays } from "@/lib/pay-period";
import { ComingShifts } from "@/components/coming-shifts";
import { shiftOn, timesText } from "@/lib/schedule";
import { getBasics, loadAbsences, loadAgents, loadShifts } from "@/lib/team";
import { clockTime, dayLabel, hoursText } from "@/lib/time";
import { agentFills, loadMetrics, loadSums } from "@/lib/metrics";
import { clock } from "./actions";
import { Numbers, type NumberRow } from "./numbers";

export const metadata: Metadata = { title: "Today" };

export default async function AgentToday({ searchParams }: PageProps<"/agent">) {
  const viewer = await requireViewer();
  const { error, missed } = await searchParams;
  const basics = await getBasics();
  const tz = basics.timeZone;
  const [[me], shifts, metrics, sums, absences] = await Promise.all([
    loadAgents({ id: viewer.id }), loadShifts(addDays(basics.today, -2), basics.today, viewer.id),
    loadMetrics(), loadSums(addDays(basics.today, -1), basics.today),
    loadAbsences(basics.today, addDays(basics.today, 6), viewer.id),
  ]);

  const absent = (d: string) => absences.has(`${viewer.id}:${d}`);
  const todayShift = me && !absent(basics.today) ? shiftOn(me, basics.today) : null;
  const open = shifts.find((s) => s.clock_out === null);
  // A shift belongs to the day it started on, so an open shift from before midnight is still "today's" work.
  const day = open?.business_date ?? basics.today;
  const todays = shifts.filter((s) => s.business_date === day);
  const seconds = todays.reduce((t, s) => t + s.worked_seconds, 0);
  const lastDone = [...todays].reverse().find((s) => s.clock_out && !s.missed_clock_out);
  const flagged = shifts.filter((s) => s.missed_clock_out);
  const numbers: NumberRow[] = agentFills(metrics).map((m) => {
    const mine = sums.filter((e) => e.metric_id === m.id && e.date === day);
    const split: Record<string, number> = {};
    for (const e of mine) for (const [k, v] of Object.entries(e.dims)) split[`${k}=${v}`] = (split[`${k}=${v}`] ?? 0) + e.value;
    return { id: m.id, name: m.name, kind: m.kind, dimensions: m.dimensions, target: m.target_day, total: mine.reduce((t, e) => t + e.value, 0), split };
  });

  const state = open
    ? open.on_break
      ? { chip: "On a break", dot: "status-warn", sub: `Clocked in at ${clockTime(open.clock_in, tz)}. Breaks are not paid.` }
      : { chip: "Working", dot: "status-ok", sub: `Clocked in at ${clockTime(open.clock_in, tz)}` }
    : {
        chip: "Clocked out", dot: "",
        sub: lastDone ? `Worked ${clockTime(lastDone.clock_in, tz)} to ${clockTime(lastDone.clock_out!, tz)}`
          : todayShift?.start ? `Your shift starts at ${todayShift.start}` : "You have not clocked in today",
      };

  const date = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <>
      <div className="px-1 pt-4">
        <div className="text-[15px] font-medium text-ink-2">{date}</div>
        <h1 className="mt-0.5 mb-0 text-[32px] font-bold tracking-[-0.025em]">Hi {viewer.name.split(" ")[0]}</h1>
      </div>

      {typeof error === "string" ? <div className="notice notice-bad" role="alert">{error}</div> : null}
      {missed === "missed" ? (
        <div className="notice notice-bad" role="alert">
          You did not clock out of your last shift, so it was not recorded as a long day. It is flagged with zero hours.{" "}
          <Link href="/agent/hours/fix">Ask for a fix</Link> and say when you finished.
        </div>
      ) : null}
      {missed !== "missed" && flagged.length ? (
        <div className="notice" role="status">
          You did not clock out on {flagged.map((s) => dayLabel(s.business_date)).join(" and ")}. That day shows zero hours until it is fixed.{" "}
          <Link href={`/agent/hours/fix?date=${flagged[0].business_date}`}>Ask for a fix</Link> and say when you finished.
        </div>
      ) : null}

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="glass flex min-w-0 flex-[1_1_320px] flex-col items-center gap-4 !rounded-[32px] p-6 text-center">
          <div className={`status ${state.dot} !text-[15px] font-medium !text-ink`} role="status">{state.chip}</div>
          {open && numbers.length ? (
            <Link
              href="/agent/clock-out"
              className="flex h-[150px] w-[150px] flex-col items-center justify-center gap-1 rounded-full border-[6px] border-white/70 bg-[#14142B] text-white no-underline shadow-[0_18px_40px_rgba(40,45,90,.22)] transition-transform hover:-translate-y-0.5 hover:text-white"
            >
              <span className="text-[22px] font-semibold tracking-[-0.01em]">Clock out</span>
              <span className="text-[15px] text-[#E4E5EC]">{hoursText(seconds)} h today</span>
            </Link>
          ) : (
          <form action={clock.bind(null, open ? "clock_out" : "clock_in")}>
            <SubmitButton
              pending="…"
              className="flex h-[150px] w-[150px] flex-col items-center justify-center gap-1 rounded-full border-[6px] border-white/70 text-white shadow-[0_18px_40px_rgba(40,45,90,.22)] transition-transform hover:-translate-y-0.5"
              style={{ background: open ? "#14142B" : "linear-gradient(180deg,#6B57F5,#4F3BE0)" }}
            >
              <span className="text-[22px] font-semibold tracking-[-0.01em]">{open ? "Clock out" : "Clock in"}</span>
              <span className="text-[15px] text-[#E4E5EC]">{hoursText(seconds)} h today</span>
            </SubmitButton>
          </form>
          )}
          <div className="text-[15px] text-ink-2">{state.sub}</div>
          {open ? (
            <form action={clock.bind(null, open.on_break ? "break_end" : "break_start")} className="w-full">
              <SubmitButton pending="…" className="btn btn-secondary w-full !min-h-12 !text-base">
                {open.on_break ? "End break" : "Start a break"}
              </SubmitButton>
            </form>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-[18px]">
        {numbers.length ? <Numbers key={day} rows={numbers} /> : null}
        <div className="glass min-w-0 px-[22px] py-1">
          <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Client</span><span className="font-semibold">{me?.clientName ?? "Not assigned yet"}</span></div>
          <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Today&apos;s shift</span><span className="font-semibold">{todayShift ? timesText(todayShift) : "Off today"}</span></div>
          <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Daily limit</span><span className="font-semibold">{me?.limitHours ?? basics.defaultLimit} hours</span></div>
          <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Breaks today</span><span className="font-semibold">{Math.round(todays.reduce((t, s) => t + s.break_seconds, 0) / 60)} min</span></div>
        </div>
        {me ? (
          <div className="glass min-w-0 px-[22px] py-4">
            <h2 className="mt-0 mb-1 text-lg font-semibold">Your next 7 days</h2>
            <ComingShifts agent={me} today={basics.today} absent={absent} />
          </div>
        ) : null}
        </div>
      </div>
    </>
  );
}
