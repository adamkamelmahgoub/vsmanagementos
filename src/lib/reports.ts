import "server-only";
import { pageStart, pageSummary, parsePage, rangeOf, within, type ClientPage } from "@/lib/client-page";
import { esc, layout, p, rowsTable, sendEmail } from "@/lib/email";
import { breakdown, formatValue } from "@/lib/metric-math";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { dayLabel, hoursText, money, rangeLabel } from "@/lib/time";

export type Schedule = {
  id: string; name: string; kind: "client_daily" | "owner_summary"; client_id: string | null;
  recipients: string[]; send_time: string; days: number[]; is_on: boolean; last_sent_on: string | null;
  /** "time": at the send time on the chosen days. "approval": when the client's shifts for the day are closed and approved. */
  send_on?: "time" | "approval";
};

export type Built = { subject: string; html: string; text: string; date: string };

const th = (text: string, right = false) =>
  `<th style="padding:9px 8px;border-bottom:1px solid #D9DCE8;font-size:12px;font-weight:600;color:#4B4E60;text-align:${right ? "right" : "left"}">${esc(text)}</th>`;
const td = (text: string, right = false, strong = false) =>
  `<td style="padding:11px 8px;border-bottom:1px solid #E6E8F0;font-size:15px;color:#14142B;text-align:${right ? "right" : "left"};font-weight:${strong ? 600 : 400}">${esc(text)}</td>`;

/** The daily results email for one client. */
export function clientReport(page: ClientPage): Built {
  const rows = pageSummary(page);
  const [weekFrom] = rangeOf("week", page.today);
  const weekEntries = within(page.entries, weekFrom, page.today);
  const todayEntries = within(page.entries, page.today, page.today);

  const main = rows.length
    ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 22px"><tr>${th("")}${th("Today", true)}${th("This week", true)}${th("Weekly target", true)}${th("This month", true)}</tr>${rows.map((r) =>
        `<tr>${td(r.metric.name, false, true)}${td(formatValue(r.metric.kind, r.today), true)}${td(formatValue(r.metric.kind, r.week), true)}${td(r.metric.target_week ? formatValue(r.metric.kind, r.metric.target_week) : "", true)}${td(formatValue(r.metric.kind, r.month), true)}</tr>`).join("")}</table>`
    : p("No results have been shared for this client yet.");

  const splits = rows.flatMap((r) => r.metric.dimensions.map((dim) => {
    const today = new Map(breakdown(r.metric, dim, todayEntries).map((b) => [b.option, b.value]));
    const week = breakdown(r.metric, dim, weekEntries);
    if (!week.length) return "";
    return `<h2 style="margin:6px 0 4px;font-size:16px">${esc(r.metric.name)} by ${esc(dim.label.toLowerCase())}</h2><table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 22px"><tr>${th("")}${th("Today", true)}${th("This week", true)}</tr>${week.map((b) =>
      `<tr>${td(b.option)}${td(formatValue(r.metric.kind, today.get(b.option) ?? 0), true)}${td(formatValue(r.metric.kind, b.value), true)}</tr>`).join("")}</table>`;
  })).join("");

  const day = dayLabel(page.today);
  return {
    date: page.today,
    subject: `${page.client}: results for ${day}`,
    html: layout(`${page.client}, ${day}`, [p(`Here are today's results from your ${esc(page.company)} team.`), main, splits].join(""), 600),
    text: [`${page.client}, ${day}`, "", ...rows.map((r) =>
      `${r.metric.name}: ${formatValue(r.metric.kind, r.today)} today, ${formatValue(r.metric.kind, r.week)} this week, ${formatValue(r.metric.kind, r.month)} this month`)].join("\n"),
  };
}

export type Summary = {
  today: string; period_start: string; period_end: string; company: string;
  agents: number; working_now: number; seconds_today: number; seconds_period: number; payroll_egp: number;
  pending_fixes: number; missed_clock_outs: number; payroll_to_approve: number; payroll_to_pay: number;
  invoices_overdue: number; invoices_to_send: number; by_client: { name: string; seconds: number }[];
};

export function needsYou(s: Summary): string[] {
  const n = (count: number, one: string, many: string) => (count ? [`${count} ${count === 1 ? one : many}`] : []);
  return [
    ...n(s.pending_fixes, "fix request to answer", "fix requests to answer"),
    ...n(s.missed_clock_outs, "missed clock-out to correct", "missed clock-outs to correct"),
    ...n(s.payroll_to_approve, "agent's payroll to approve for the last period", "agents' payroll to approve for the last period"),
    ...n(s.payroll_to_pay, "approved payroll line to pay", "approved payroll lines to pay"),
    ...n(s.invoices_to_send, "client to invoice for the last period", "clients to invoice for the last period"),
    ...n(s.invoices_overdue, "invoice overdue", "invoices overdue"),
  ];
}

/** The owner's end-of-day summary. */
export function ownerSummary(s: Summary, appUrl: string): Built {
  const needs = needsYou(s);
  const rows: [string, string, boolean?][] = [
    ["Working now", `${s.working_now} of ${s.agents}`],
    ["Hours today", hoursText(Number(s.seconds_today))],
    [`Hours this pay period (${rangeLabel(s.period_start, s.period_end)})`, hoursText(Number(s.seconds_period))],
    ["Payroll so far", `${money(Number(s.payroll_egp))} EGP`, true],
  ];
  const clients = s.by_client.length
    ? `<h2 style="margin:6px 0 4px;font-size:16px">Hours by client today</h2>${rowsTable(s.by_client.map((c): [string, string] => [c.name, hoursText(Number(c.seconds))]))}`
    : "";
  const list = needs.length
    ? `<h2 style="margin:6px 0 8px;font-size:16px">Needs you</h2><ul style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.6;color:#33364A">${needs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
    : p("Nothing needs you right now.");
  const day = dayLabel(s.today);
  return {
    date: s.today,
    subject: `${s.company} daily summary, ${day}`,
    html: layout(`Daily summary, ${day}`, [rowsTable(rows), list, clients,
      `<a href="${esc(appUrl)}/today" style="display:inline-block;padding:14px 26px;border-radius:999px;background:#4F3BE0;color:#ffffff;font-weight:600;font-size:16px;text-decoration:none">Open Victory Sync</a>`].join(""), 560),
    text: [`Daily summary, ${day}`, "", ...rows.map(([a, b]) => `${a}: ${b}`), "", needs.length ? `Needs you:\n- ${needs.join("\n- ")}` : "Nothing needs you right now.", "", `${appUrl}/today`].join("\n"),
  };
}

/**
 * Builds a report. "system" is the scheduled sender, which has no signed-in user and uses the
 * service key; "user" builds a client report with the signed-in person's own permissions.
 * The owner summary always comes from the service-only summary function.
 */
export async function buildReport(schedule: Pick<Schedule, "kind" | "client_id">, mode: "system" | "user", appUrl: string, today: string): Promise<Built> {
  const admin = createAdminClient();
  if (schedule.kind === "owner_summary") {
    const { data, error } = await admin.rpc("system_summary");
    if (error || !data) throw new Error(error?.message ?? "Could not build the summary");
    return ownerSummary(data as Summary, appUrl);
  }
  const db = mode === "system" ? admin : await createClient();
  const { data, error } = await db.rpc(mode === "system" ? "system_client_page" : "client_page_for", {
    p_client: schedule.client_id, p_from: pageStart(today), p_to: today,
  });
  const page = parsePage(data);
  if (error || !page) throw new Error(error?.message ?? "Could not read this client's results");
  // The report is for the day asked for, which is not always the day it is sent (a shift can be approved the next morning).
  return clientReport({ ...page, today });
}

/** Sends a built report to every recipient. Returns an error message instead of throwing. */
export async function deliver(built: Built, recipients: string[]): Promise<string | null> {
  try {
    await sendEmail({ to: recipients, subject: built.subject, html: built.html, text: built.text });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * Sends one scheduled report for a day, at most once: the day is claimed first, so two
 * runs at the same moment cannot both send it, and released again if the send fails.
 */
export async function sendScheduled(s: Schedule, date: string, sentBy: string | null): Promise<{ id: string; sent?: boolean; skipped?: boolean; error?: string | null; recipients: string[] }> {
  const admin = createAdminClient();
  const claim = await admin.from("report_schedules").update({ last_sent_on: date })
    .eq("id", s.id).or(`last_sent_on.is.null,last_sent_on.lt.${date}`).select("id");
  if (!claim.data?.length) return { id: s.id, skipped: true, recipients: s.recipients };

  let subject = s.name;
  let problem: string | null;
  try {
    const built = await buildReport(s, "system", env.appUrl, date);
    subject = built.subject;
    problem = await deliver(built, s.recipients);
  } catch (e) {
    problem = (e as Error).message;
  }
  await admin.from("report_sends").insert({
    schedule_id: s.id, business_date: date, recipients: s.recipients, subject, status: problem ? "failed" : "sent", error: problem, sent_by: sentBy,
  });
  if (problem) await admin.from("report_schedules").update({ last_sent_on: s.last_sent_on }).eq("id", s.id);
  return { id: s.id, sent: !problem, error: problem, recipients: s.recipients };
}

/**
 * Called when a client's last waiting shift for a day is approved: sends every report
 * for that client that is set to go out on approval. Returns who it went to and any problem.
 */
export async function sendApprovalReports(clientId: string, date: string, sentBy: string): Promise<{ sentTo: string[]; problems: string[] }> {
  const admin = createAdminClient();
  const { data } = await admin.from("report_schedules").select("*")
    .eq("kind", "client_daily").eq("client_id", clientId).eq("is_on", true).eq("send_on", "approval");
  const results = await Promise.all(((data ?? []) as Schedule[]).map((s) => sendScheduled(s, date, sentBy)));
  return {
    sentTo: [...new Set(results.filter((r) => r.sent).flatMap((r) => r.recipients))],
    problems: results.flatMap((r) => (r.error ? [r.error] : [])),
  };
}

/** "Every workday at 18:00", or when it goes out on approval. */
export function scheduleText(s: Pick<Schedule, "days" | "send_time" | "send_on">): string {
  if (s.send_on === "approval") return "As soon as the day's shifts are closed and approved";
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const days = [...s.days].sort();
  const which = days.join() === "1,2,3,4,5" ? "Every workday" : days.length === 7 ? "Every day" : days.map((d) => names[d - 1]).join(", ");
  return `${which} at ${s.send_time.slice(0, 5)}`;
}
