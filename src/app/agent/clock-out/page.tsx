import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { requireViewer } from "@/lib/auth";
import { agentFills, loadMetrics, loadSums } from "@/lib/metrics";
import { addDays } from "@/lib/pay-period";
import { getBasics, loadShifts } from "@/lib/team";
import { clockTime, hoursText } from "@/lib/time";
import { clock } from "../actions";
import { Numbers, type NumberRow } from "../numbers";

export const metadata: Metadata = { title: "Clock out" };

/** Before clocking out, the agent checks the numbers they logged for the day. */
export default async function ClockOut() {
  const viewer = await requireViewer();
  const basics = await getBasics();
  const [shifts, metrics, sums] = await Promise.all([
    loadShifts(addDays(basics.today, -2), basics.today, viewer.id), loadMetrics(), loadSums(addDays(basics.today, -1), basics.today),
  ]);
  const open = shifts.find((s) => s.clock_out === null);
  if (!open) redirect("/agent");
  const day = open.business_date;
  const rows: NumberRow[] = agentFills(metrics).map((m) => {
    const mine = sums.filter((e) => e.metric_id === m.id && e.date === day);
    const split: Record<string, number> = {};
    for (const e of mine) for (const [k, v] of Object.entries(e.dims)) split[`${k}=${v}`] = (split[`${k}=${v}`] ?? 0) + e.value;
    return { id: m.id, name: m.name, kind: m.kind, dimensions: m.dimensions, target: m.target_day, total: mine.reduce((t, e) => t + e.value, 0), split };
  });
  const seconds = shifts.filter((s) => s.business_date === day).reduce((t, s) => t + s.worked_seconds, 0);

  return (
    <>
      <div className="px-1 pt-4">
        <Link href="/agent" className="text-[15px] font-medium">Back</Link>
        <h1 className="mt-1 mb-0 text-[32px] font-bold tracking-[-0.025em]">Check your numbers</h1>
        <div className="text-[15px] text-ink-2">
          Clocked in at {clockTime(open.clock_in, basics.timeZone)}, {hoursText(seconds)} hours so far. Fix anything that is off, then clock out.
        </div>
      </div>
      <div className="flex max-w-[560px] flex-col gap-4">
        {rows.length ? <Numbers rows={rows} /> : null}
        <form action={clock.bind(null, "clock_out")}>
          <SubmitButton pending="Clocking out…" className="btn btn-primary btn-lg w-full">These are right. Clock out</SubmitButton>
        </form>
      </div>
    </>
  );
}
