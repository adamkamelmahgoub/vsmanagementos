import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/lib/auth";
import { addDays, periodFor } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { timeLeft, usualDay } from "@/lib/outlook";
import { getBasics, loadAbsences, loadAgents, loadShifts } from "@/lib/team";
import { dayLabel, money, rangeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Pay" };

type Pay = { status: string; hours: number; rate_egp: number; base_egp: number; bonus_egp: number; deduction_egp: number; total_egp: number;
  detail: { kind: "bonus" | "deduction"; label: string; amount: number }[] };

export default async function AgentPay() {
  const viewer = await requireViewer();
  const basics = await getBasics();
  const period = periodFor(basics.today, basics.rule);
  const supabase = await createClient();
  const [{ data: rows }, [me], shifts, absences, { data: slips }] = await Promise.all([
    supabase.rpc("my_pay", { p_start: basics.today }),
    loadAgents({ id: viewer.id }),
    loadShifts(addDays(period.start, -basics.rule.days), period.end, viewer.id), loadAbsences(period.start, period.end, viewer.id),
    supabase.from("payslips").select("id, period_start, period_end, data").order("period_start", { ascending: false }).limit(26),
  ]);
  const pay = (rows as Pay[] | null)?.[0];
  const rate = Number(pay?.rate_egp ?? 0);
  const total = Number(pay?.total_egp ?? 0);
  const length = Math.round((Date.parse(period.end) - Date.parse(period.start)) / 86400000) + 1;
  // The same sum the owner sees on Agents, so both read the same number.
  const left = me ? timeLeft({
    agent: me, shifts: shifts.filter((s) => s.business_date >= period.start), usual: usualDay(me, shifts, basics.today),
    today: basics.today, end: period.end, isOff: (d) => absences.has(`${viewer.id}:${d}`),
  }) : null;
  const expected = left === null ? null : Math.round(total + (left / 3600) * rate);

  return (
    <>
      <div className="px-1 pt-4">
        <div className="text-[15px] font-medium text-ink-2">Paid every {Math.round(length / 7)} weeks</div>
        <h1 className="mt-0.5 mb-0 text-[32px] font-bold tracking-[-0.025em]">My pay</h1>
      </div>

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          <div className="glass !rounded-[26px] p-[22px]">
            <div className="text-base text-ink-2">Earned so far</div>
            <div className="mt-1 text-[40px] leading-tight font-bold tracking-[-0.03em]">
              {money(total)} <span className="text-xl font-semibold text-ink-2">EGP</span>
            </div>
            <div className="mt-1 text-[15px] text-ink-2">
              {rate ? `${Number(pay?.hours ?? 0).toFixed(1)} hours at ${money(rate)} EGP per hour` : "Your hourly rate has not been set yet."}
            </div>
            {(pay?.detail ?? []).length ? (
              <ul className="mt-3 mb-0 flex list-none flex-col gap-1 border-t border-line p-0 pt-3 text-[15px]">
                {pay!.detail.map((d, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words text-ink-2">{d.kind === "deduction" ? "Deduction" : "Bonus"}: {d.label}</span>
                    <span className="flex-none font-semibold">{d.kind === "deduction" ? "-" : "+"}{money(Number(d.amount))} EGP</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="glass !rounded-[26px] px-[22px] py-1">
            <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Expected this period</span><span className="font-semibold">{rate && expected !== null ? `${money(expected)} EGP` : "Not known yet"}</span></div>
            <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Pay period</span><span className="font-semibold">{rangeLabel(period.start, period.end)}</span></div>
            <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Period ends</span><span className="font-semibold">{dayLabel(period.end)}</span></div>
            <div className="row !py-[15px] text-base"><span className="flex-1 text-ink-2">Paid by</span><span className="font-semibold">{me?.payoutMethod ?? "Not set yet"}</span></div>
          </div>
          <div className="hint text-center">Expected pay assumes you work every shift left in this period. You are paid after the period is checked and approved.</div>
        </div>

        <div className="glass min-w-0 flex-[1_1_320px] !rounded-[26px] px-[22px] py-4">
          <h2 className="mt-0 mb-1 text-lg font-semibold">Payslips</h2>
          {(slips ?? []).map((s) => (
            <Link key={s.id} href={`/agent/pay/${s.id}`} className="row !flex-nowrap justify-between !py-[14px] text-base text-ink no-underline hover:text-ink">
              <span className="min-w-0">
                <span className="block font-semibold">{rangeLabel(s.period_start, s.period_end)}</span>
                <span className="block text-sm text-ink-2">Paid {dayLabel((s.data as { paid_on: string }).paid_on)}</span>
              </span>
              <span className="flex-none font-semibold">{money(Number((s.data as { total_egp: number }).total_egp))} EGP</span>
            </Link>
          ))}
          {!(slips ?? []).length ? (
            <div className="py-3 text-base text-ink-2">Your first payslip appears here after you are paid for a period. This one ends {dayLabel(period.end)}.</div>
          ) : null}
        </div>
      </div>
    </>
  );
}
