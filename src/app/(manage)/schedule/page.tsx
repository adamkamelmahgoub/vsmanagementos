import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash, Panel } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { shiftOn, shiftSeconds, timesText } from "@/lib/schedule";
import { getBasics, loadAbsences, loadAgents } from "@/lib/team";
import { dayLabel, dayShort, hoursText, rangeLabel } from "@/lib/time";
import { planShift } from "./actions";

export const metadata: Metadata = { title: "Schedule" };

const PILL = "inline-block rounded-[12px] px-2.5 py-1.5 text-[13px] leading-[1.3] font-semibold";
const LOOK = {
  usual: `${PILL} bg-[rgba(122,102,255,.12)] text-[#35208f]`,
  changed: `${PILL} bg-[rgba(245,165,36,.24)] text-[#633E00]`,
  extra: `${PILL} bg-[rgba(48,164,108,.18)] text-[#17603D]`,
  none: `${PILL} bg-[rgba(169,173,191,.3)] text-ink-3`,
};
const NOTE = { usual: "", changed: "Changed", extra: "Extra" };

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const viewer = await requireArea("hours");
  const query = await searchParams;
  const basics = await getBasics();
  const thisWeek = addDays(basics.today, 1 - isoWeekday(basics.today));
  const week = typeof query.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.week) && !Number.isNaN(Date.parse(query.week)) && isoWeekday(query.week) === 1 ? query.week : thisWeek;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const [all, absences] = await Promise.all([loadAgents(), loadAbsences(week, days[6])]);
  const agents = all.filter((a) => a.status === "active");
  const canPlan = viewer.can("hours", true) || viewer.can("agents", true);
  const canEditAgent = viewer.can("agents", true);

  const picked = canPlan ? agents.find((a) => a.id === query.agent) : undefined;
  const date = typeof query.date === "string" && days.includes(query.date) ? query.date : undefined;
  const now = picked && date ? shiftOn(picked, date) : null;
  const change = picked && date ? picked.changes[date] : undefined;

  const rows = agents.map((a) => {
    const cells = days.map((d) => {
      const absent = absences.has(`${a.id}:${d}`);
      const shift = shiftOn(a, d);
      return { date: d, absent, shift, takenAway: !shift && !!a.changes[d]?.off, seconds: !absent && shift ? shiftSeconds(shift) : 0 };
    });
    return { agent: a, cells, planned: cells.reduce((t, c) => t + (c.seconds ?? 0), 0), unknown: cells.some((c) => c.seconds === null) };
  });

  return (
    <>
      <PageHeader title="Schedule" subtitle={`${week === thisWeek ? "This week" : "Week"}, ${rangeLabel(week, days[6])}`}>
        <Link href={`/schedule?week=${addDays(week, -7)}`} className="btn btn-secondary">Earlier</Link>
        {week !== thisWeek ? <Link href="/schedule" className="btn btn-secondary">This week</Link> : null}
        <Link href={`/schedule?week=${addDays(week, 7)}`} className="btn btn-secondary">Later</Link>
      </PageHeader>
      <Flash params={query} />

      {picked && date ? (
        <Panel title={`${picked.name}, ${dayLabel(date)}`} action={<Link href={`/schedule?week=${week}`} className="btn btn-secondary btn-sm">Close</Link>}>
          <div className="hint px-1">
            {absences.has(`${picked.id}:${date}`) ? "Marked absent. " : now ? `Now: ${timesText(now)}${now.kind === "usual" ? " (usual shift)" : ""}. ` : "No shift on this day. "}
            {change?.note ? `Note: ${change.note}` : ""}
          </div>
          <form key={`${picked.id}:${date}`} action={planShift.bind(null, picked.id, date)} className="flex flex-wrap items-end gap-3 px-1">
            <input type="hidden" name="what" value="shift" />
            <div className="flex-[1_1_130px]"><label htmlFor="start" className="label">Starts</label><input id="start" name="start" type="time" required defaultValue={now?.start ?? picked.shiftStart ?? ""} className="field mt-2" /></div>
            <div className="flex-[1_1_130px]"><label htmlFor="end" className="label">Ends</label><input id="end" name="end" type="time" required defaultValue={now?.end ?? picked.shiftEnd ?? ""} className="field mt-2" /></div>
            <div className="flex-[3_1_200px]"><label htmlFor="note" className="label">Note (the agent sees it)</label><input id="note" name="note" maxLength={200} defaultValue={change?.note ?? ""} className="field mt-2" /></div>
            <SubmitButton>{now ? "Save shift" : "Add shift"}</SubmitButton>
          </form>
          <div className="flex flex-wrap gap-2.5 px-1 pt-1">
            {now ? (
              <form action={planShift.bind(null, picked.id, date)}><input type="hidden" name="what" value="off" /><SubmitButton className="btn btn-secondary btn-danger btn-sm">Take this shift away</SubmitButton></form>
            ) : null}
            {change ? (
              <form action={planShift.bind(null, picked.id, date)}><input type="hidden" name="what" value="usual" /><SubmitButton className="btn btn-secondary btn-sm">Back to usual</SubmitButton></form>
            ) : null}
          </div>
        </Panel>
      ) : null}

      <div className="glass overflow-x-auto px-3.5 pt-2.5 pb-1.5">
        <table className="w-full min-w-[980px] border-separate border-spacing-0">
          <thead>
            <tr className="text-left text-[13px] text-ink-2">
              <th scope="col" className="border-b border-line px-3 py-4 font-medium">Agent</th>
              {days.map((d) => <th key={d} scope="col" className={`border-b border-line px-2 py-4 ${d === basics.today ? "font-semibold text-ink" : "font-medium"}`}>{dayShort(d)}</th>)}
              <th scope="col" className="border-b border-line px-3 py-4 text-right font-medium">Planned</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ agent: a, cells, planned, unknown }) => (
              <tr key={a.id} className="text-[15px]">
                <th scope="row" className="border-b border-line px-3 py-3.5 text-left font-semibold">
                  {viewer.can("agents") ? <Link href={`/agents/${a.id}`} className="no-underline">{a.name}</Link> : a.name}
                  <span className="block text-[13px] font-normal text-ink-2">{a.limitHours} h daily limit</span>
                  {canEditAgent ? <Link href={`/agents/${a.id}/edit`} className="text-[13px] font-medium whitespace-nowrap">Usual shift and limit</Link> : null}
                </th>
                {cells.map((c) => {
                  const words = c.absent ? "Absent" : c.shift ? timesText(c.shift) : c.takenAway ? "Off" : "";
                  const extra = !c.absent && c.shift ? NOTE[c.shift.kind] : "";
                  const body = words ? (
                    <span className={c.absent || !c.shift ? LOOK.none : LOOK[c.shift.kind]}>{extra ? <span className="block text-[12px]">{extra}</span> : null}{words}</span>
                  ) : <span aria-hidden="true" className="px-2.5 text-ink-2">{canPlan ? "+" : "·"}</span>;
                  return (
                    <td key={c.date} className="border-b border-line px-2 py-3.5">
                      {canPlan ? (
                        <Link
                          href={`/schedule?week=${week}&agent=${a.id}&date=${c.date}`} className="inline-block min-h-8 min-w-8 rounded-[12px] no-underline hover:opacity-75"
                          aria-label={`${a.name}, ${dayLabel(c.date)}: ${[extra, words || "no shift"].filter(Boolean).join(" ")}. Change`}
                        >{body}</Link>
                      ) : body}
                    </td>
                  );
                })}
                <td className="border-b border-line px-3 py-3.5 text-right font-semibold whitespace-nowrap">{unknown && !planned ? <span className="font-normal text-ink-2">Set times</span> : <>{hoursText(planned)} h{unknown ? <span className="block text-[13px] font-normal text-ink-2">Some times not set</span> : null}</>}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={9} className="px-3 py-5 text-[15px] text-ink-3">No agents to show yet.</td></tr> : null}
            {rows.length ? (
              <tr className="text-[13px] text-ink-2">
                <th scope="row" className="px-3 py-3.5 text-left font-medium">People on</th>
                {days.map((d, i) => <td key={d} className="px-4 py-3.5 font-semibold text-ink">{rows.filter((r) => r.cells[i].shift && !r.cells[i].absent).length}</td>)}
                <td className="px-3 py-3.5 text-right font-semibold whitespace-nowrap text-ink">{hoursText(rows.reduce((t, r) => t + r.planned, 0))} h</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="hint px-1.5">{canPlan ? "Choose any day to give an extra shift, change its times or take it away. " : ""}Agents see their coming shifts in their app. Times are in the company time zone.</div>
    </>
  );
}
