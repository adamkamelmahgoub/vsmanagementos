import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const { data } = await supabase.rpc("company_basics").maybeSingle<{ timezone: string }>();
  const timeZone = data?.timezone ?? "Africa/Cairo";
  const now = new Date();

  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const date = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(now);

  return (
    <>
      <PageHeader title={`${greeting}, ${viewer.name.split(" ")[0]}`} subtitle={date} />
      <div className="glass p-[22px]">
        <h2 className="mx-1 mt-0 mb-2 text-xl font-semibold tracking-[-0.01em]">Needs you</h2>
        <div className="tile px-4 py-3.5 text-[15px] text-ink-3">
          Nothing yet. Live numbers and alerts show here once agents start clocking in.
        </div>
      </div>
    </>
  );
}
