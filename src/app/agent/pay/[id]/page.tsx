import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { payslipRows, type PayslipData } from "@/lib/email";
import { createClient } from "@/lib/supabase/server";
import { rangeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Payslip" };

export default async function Payslip({ params }: PageProps<"/agent/pay/[id]">) {
  await requireViewer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  // Row level security returns a payslip only to the agent it belongs to.
  const { data: slip } = await supabase.from("payslips").select("data, period_start, period_end").eq("id", id).maybeSingle();
  if (!slip) notFound();
  const data = slip.data as PayslipData;
  const range = rangeLabel(slip.period_start, slip.period_end);

  return (
    <>
      <div className="px-1 pt-4">
        <Link href="/agent/pay" className="text-[15px] font-medium">Back to pay</Link>
        <h1 className="mt-1 mb-0 text-[32px] font-bold tracking-[-0.025em]">Payslip</h1>
        <div className="text-[15px] text-ink-2">{data.company}, {data.agent_name}</div>
      </div>
      <div className="glass max-w-[560px] !rounded-[26px] px-[22px] py-1">
        {payslipRows(data, range).map(([label, value, strong]) => (
          <div key={label} className="row !py-[15px] text-base">
            <span className="min-w-0 flex-1 break-words text-ink-2">{label}</span>
            <span className={strong ? "text-lg font-bold" : "font-semibold"}>{value}</span>
          </div>
        ))}
      </div>
    </>
  );
}
