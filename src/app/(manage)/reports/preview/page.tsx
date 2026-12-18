import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { env } from "@/lib/env";
import { buildReport, type Built, type Schedule } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

export const metadata: Metadata = { title: "Email preview" };

/** Shows the email exactly as it would be sent right now, without sending it. */
export default async function ReportPreview({ searchParams }: PageProps<"/reports/preview">) {
  const viewer = await requireArea("reports");
  const { schedule: scheduleId, client } = await searchParams;
  const { today } = await getBasics();
  const supabase = await createClient();

  let target: Pick<Schedule, "kind" | "client_id"> | null = null;
  let recipients: string[] = [];
  if (typeof scheduleId === "string") {
    const { data } = await supabase.from("report_schedules").select("kind, client_id, recipients").eq("id", scheduleId).maybeSingle();
    if (data) { target = data as Pick<Schedule, "kind" | "client_id">; recipients = data.recipients; }
  } else if (typeof client === "string") {
    target = { kind: "client_daily", client_id: client };
  }

  let built: Built | null = null;
  let problem: string | null = null;
  if (!target) problem = "Choose a report to preview.";
  else if (target.kind === "owner_summary" && viewer.role !== "owner") problem = "Only the owner can see the owner summary.";
  else {
    try { built = await buildReport(target, "user", env.appUrl, today); } catch (e) { problem = (e as Error).message; }
  }

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href="/reports" className="text-[15px] font-medium">Back to reports</Link></div>
      <PageHeader title="Email preview" subtitle={built ? built.subject : "Reports"} />
      {problem ? <div className="notice notice-bad" role="alert">{problem}</div> : null}
      {built ? (
        <div className="glass flex flex-col gap-3 p-[22px]">
          <div className="text-[15px] text-ink-2 break-words">
            Subject: <span className="font-semibold text-ink">{built.subject}</span>
            {recipients.length ? <><br />To: {recipients.join(", ")}</> : null}
          </div>
          <iframe title="Email preview" srcDoc={built.html} sandbox="" className="h-[720px] w-full rounded-[18px] border border-line bg-white" />
        </div>
      ) : null}
    </>
  );
}
