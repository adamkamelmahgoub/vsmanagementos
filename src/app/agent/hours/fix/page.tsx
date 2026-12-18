import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { currentPeriod, getBasics } from "@/lib/team";
import { dayLabel } from "@/lib/time";
import { AskForm } from "./ask-form";

export const metadata: Metadata = { title: "Ask for a fix" };

export default async function AskPage({ searchParams }: PageProps<"/agent/hours/fix">) {
  await requireViewer();
  const { date } = await searchParams;
  const basics = await getBasics();
  const period = currentPeriod(basics);
  const supabase = await createClient();
  const { data: locks } = await supabase.from("approved_weeks").select("week_start").gte("week_start", addDays(period.start, -7));
  const locked = new Set((locks ?? []).map((l) => l.week_start));

  // Days of this pay period so far, newest first, leaving out weeks that are already approved.
  const days = Array.from({ length: basics.rule.days }, (_, i) => addDays(period.start, i))
    .filter((d) => d <= basics.today && !locked.has(addDays(d, 1 - isoWeekday(d))))
    .reverse()
    .map((d) => ({ value: d, label: d === basics.today ? `Today, ${dayLabel(d)}` : dayLabel(d) }));
  const initial = typeof date === "string" && days.some((d) => d.value === date) ? date : days[0]?.value ?? basics.today;

  return (
    <>
      <h1 className="mx-1 mt-4 mb-0 text-[32px] font-bold tracking-[-0.025em]">Ask for a fix</h1>
      {days.length ? <AskForm days={days} initial={initial} /> : (
        <div className="glass p-[22px] text-[15px] text-ink-3">Every day in this pay period is already approved. Talk to your manager.</div>
      )}
    </>
  );
}
