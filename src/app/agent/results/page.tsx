import type { Metadata } from "next";
import { Progress } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { formatValue, metricValues, progress } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { getBasics } from "@/lib/team";
import { dayLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Results" };

export default async function AgentResults() {
  await requireViewer();
  const basics = await getBasics();
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  // Row level security returns only this agent's own entries and their own metric set.
  const [all, sums] = await Promise.all([loadMetrics(), loadSums(weekStart, basics.today)]);
  const metrics = all.filter((m) => m.show_agent);
  const week = metricValues(all, sums);
  const today = metricValues(all, sums.filter((e) => e.date === basics.today));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((d) => d <= basics.today).reverse();
  const withTarget = metrics.filter((m) => m.target_day);
  const entered = metrics.filter((m) => m.fill !== "calculated");

  return (
    <>
      <div className="px-1 pt-4">
        <div className="text-[15px] font-medium text-ink-2">This week</div>
        <h1 className="mt-0.5 mb-0 text-[32px] font-bold tracking-[-0.025em]">My results</h1>
      </div>

      {!metrics.length ? (
        <div className="glass !rounded-[26px] p-[22px] text-base text-ink-2">
          Your numbers show here once your manager sets up what to track for your client.
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-[18px]">
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              {metrics.slice(0, 6).map((m) => (
                <div key={m.id} className="glass min-w-0 !rounded-[22px] px-[18px] py-4">
                  <div className="text-sm text-ink-2 break-words">{m.name}</div>
                  <div className="mt-1 text-[28px] font-bold tracking-[-0.02em]">{formatValue(m.kind, week.get(m.id))}</div>
                </div>
              ))}
            </div>
            {withTarget.map((m) => {
              const value = today.get(m.id) ?? 0;
              return (
                <div key={m.id} className="glass !rounded-[26px] px-[22px] py-[18px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 text-base text-ink-2 break-words">Today&apos;s target: {m.name.toLowerCase()}</div>
                    <div className="flex-none text-base font-semibold">{formatValue(m.kind, value)} of {formatValue(m.kind, m.target_day)}</div>
                  </div>
                  <div className="mt-3"><Progress share={progress(value, m.target_day) ?? 0} label={`${m.name} today against target`} /></div>
                </div>
              );
            })}
          </div>

          <div className="glass min-w-0 flex-[1_1_320px] !rounded-[26px] px-[22px] py-1">
            {days.map((d) => {
              const dayValues = metricValues(all, sums.filter((e) => e.date === d));
              const parts = entered.slice(0, 3).map((m) => `${formatValue(m.kind, dayValues.get(m.id))} ${m.name.toLowerCase()}`);
              return (
                <div key={d} className="row !flex-nowrap justify-between !py-[15px] text-base">
                  <span className="flex-none font-semibold">{d === basics.today ? "Today" : dayLabel(d)}</span>
                  <span className="min-w-0 text-right text-ink-2 break-words">{parts.join(" / ") || "Nothing logged"}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
