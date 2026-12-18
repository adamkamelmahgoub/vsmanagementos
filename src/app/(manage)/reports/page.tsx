import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Reveal } from "@/components/ui";
import { formatWhen } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import { scheduleText, type Schedule } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { addSchedule, deleteSchedule, sendNow, toggleSchedule } from "./actions";

export const metadata: Metadata = { title: "Reports" };

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const viewer = await requireArea("reports");
  const params = await searchParams;
  const basics = await getBasics();
  const supabase = await createClient();
  const [{ data: schedules }, { data: sends }, { data: clients }] = await Promise.all([
    supabase.from("report_schedules").select("*").order("created_at"),
    supabase.from("report_sends").select("id, schedule_id, sent_at, subject, status, error, recipients").order("sent_at", { ascending: false }).limit(12),
    supabase.from("clients").select("id, name").eq("is_active", true).order("name"),
  ]);
  const canEdit = viewer.can("reports", true);
  const list = (schedules ?? []) as Schedule[];
  const clientName = new Map((clients ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader title="Reports" subtitle="Sent for you on a schedule" />
      <Flash params={params} />

      <Panel title="Scheduled reports">
        {list.map((s) => (
          <div key={s.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
            <div className="min-w-0 flex-[3_1_240px]">
              <div className="text-[15px] font-semibold break-words">
                {s.name}{s.client_id ? `, ${clientName.get(s.client_id) ?? "client"}` : ""}
              </div>
              <div className="mt-0.5 text-sm leading-[1.4] text-ink-2 break-words">
                {scheduleText(s)}{s.send_on === "approval" ? "" : ` (${basics.timeZone.split("/").pop()?.replace("_", " ")} time)`} to {s.recipients.join(", ")}
              </div>
            </div>
            <span className={`${s.is_on ? "status status-ok" : "status"} flex-none`}>{s.is_on ? "On" : "Off"}</span>
            <div className="flex max-w-full flex-initial flex-wrap gap-2">
              <Link href={`/reports/preview?schedule=${s.id}`} className="btn btn-secondary btn-sm">Preview</Link>
              {canEdit ? (
                <>
                  <form action={sendNow.bind(null, s.id)}><SubmitButton className="btn btn-secondary btn-sm" pending="Sending…">Send now</SubmitButton></form>
                  <form action={toggleSchedule.bind(null, s.id, !s.is_on)}><button className="btn btn-secondary btn-sm">{s.is_on ? "Turn off" : "Turn on"}</button></form>
                  <form action={deleteSchedule.bind(null, s.id)}><button className="btn btn-secondary btn-sm btn-danger" aria-label={`Delete ${s.name}`}>Delete</button></form>
                </>
              ) : null}
            </div>
          </div>
        ))}
        {!list.length ? <Empty>No reports yet. A client report emails each client their results at the end of the day. The owner summary emails you the day in one message.</Empty> : null}

        {canEdit ? (
          <Reveal label="New report" primary>
            <form action={addSchedule} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <label htmlFor="kind" className="label">What to send</label>
                  <select id="kind" name="kind" className="field">
                    <option value="client_daily">A client&apos;s daily results</option>
                    {viewer.role === "owner" ? <option value="owner_summary">My daily summary (owner)</option> : null}
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="client_id" className="label">Client (for client results)</label>
                  <select id="client_id" name="client_id" defaultValue="" className="field">
                    <option value="">Choose</option>
                    {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="name" className="label">Name (optional)</label>
                  <input id="name" name="name" maxLength={80} placeholder="Daily results" className="field" />
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="send_on" className="label">When to send client results</label>
                  <select id="send_on" name="send_on" defaultValue="approval" className="field" aria-describedby="when-help">
                    <option value="approval">When the day&apos;s shifts are closed and approved</option>
                    <option value="time">At a set time</option>
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="send_time" className="label">Set time (company time)</label>
                  <input id="send_time" name="send_time" type="time" defaultValue="18:00" className="field" />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="recipients" className="label">Send to</label>
                <input id="recipients" name="recipients" required placeholder="name@client.com, you@victorysync.com" className="field" aria-describedby="rec-help" />
                <div id="rec-help" className="hint">Separate addresses with commas.</div>
              </div>
              <div id="when-help" className="hint -mt-1">
                On approval, the report goes out the moment a manager approves the last of that client&apos;s shifts for the day on the Hours screen.
                The set time and days below are only used for &quot;At a set time&quot; and for the owner summary, which is checked once a day.
              </div>
              <fieldset className="m-0 flex flex-wrap gap-x-5 gap-y-2 border-0 p-0">
                <legend className="label mb-2 p-0">Days</legend>
                {DAYS.map((d, i) => (
                  <label key={d} className="flex min-h-11 items-center gap-2 text-[15px]">
                    <input type="checkbox" name="days" value={i + 1} defaultChecked={basics.rule.workdays.includes(i + 1)} className="h-5 w-5 accent-[#4F3BE0]" />
                    {d}
                  </label>
                ))}
              </fieldset>
              <div><SubmitButton pending="Creating…">Create report</SubmitButton></div>
            </form>
          </Reveal>
        ) : null}
      </Panel>

      <Panel title="Recently sent">
        {(sends ?? []).map((x) => (
          <div key={x.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold break-words">{x.subject}</div>
              <div className="text-sm text-ink-2 break-words">{formatWhen(x.sent_at, basics.timeZone)} to {x.recipients.join(", ")}{x.error ? `. ${x.error}` : ""}</div>
            </div>
            <span className={x.status === "sent" ? "status status-ok" : "status status-bad"}>{x.status === "sent" ? "Sent" : "Failed"}</span>
          </div>
        ))}
        {!(sends ?? []).length ? <Empty>Nothing has been sent yet.</Empty> : null}
      </Panel>
    </>
  );
}
