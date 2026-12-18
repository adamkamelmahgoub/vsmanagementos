import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Today" };

export default async function AgentToday() {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const { data } = await supabase.rpc("company_basics").maybeSingle<{ timezone: string }>();
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: data?.timezone ?? "Africa/Cairo", weekday: "long", day: "numeric", month: "long",
  }).format(new Date());

  return (
    <>
      <div className="px-1 pt-4">
        <div className="text-[15px] font-medium text-ink-2">{date}</div>
        <h1 className="mt-0.5 mb-0 text-[32px] font-bold tracking-[-0.025em]">Hi {viewer.name.split(" ")[0]}</h1>
      </div>
      <div className="glass p-[22px] text-[15px] text-ink-3">
        Your login works. Clocking in arrives in phase 2 of the build.
      </div>
    </>
  );
}
