"use server";

import { revalidatePath } from "next/cache";
import { requireArea } from "@/lib/auth";
import { env } from "@/lib/env";
import { field, finish } from "@/lib/flash";
import { buildReport, deliver, type Schedule } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function addSchedule(form: FormData): Promise<void> {
  const viewer = await requireArea("reports", true);
  const kind = field(form, "kind") === "owner_summary" ? "owner_summary" : "client_daily";
  if (kind === "owner_summary" && viewer.role !== "owner") finish("/reports", "Only the owner can set up the owner summary. It includes payroll.");
  const client = field(form, "client_id");
  if (kind === "client_daily" && !client) finish("/reports", "Choose the client.");
  const recipients = [...new Set(field(form, "recipients").toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if (!recipients.length) finish("/reports", "Add at least one email address.");
  const bad = recipients.find((r) => !EMAIL.test(r));
  if (bad) finish("/reports", `"${bad}" is not an email address.`);
  if (recipients.length > 20) finish("/reports", "A report can go to 20 people at most.");
  // Client results go out on approval unless a set time is chosen. The owner summary is always timed.
  const onApproval = kind === "client_daily" && field(form, "send_on") !== "time";
  const time = field(form, "send_time") || "18:00";
  if (!onApproval && !/^\d{2}:\d{2}$/.test(time)) finish("/reports", "Choose the time to send it.");
  const picked = form.getAll("days").map(Number).filter((d) => d >= 1 && d <= 7);
  const days = onApproval && !picked.length ? [1, 2, 3, 4, 5, 6, 7] : picked;
  if (!days.length) finish("/reports", "Choose at least one day.");
  const name = field(form, "name") || (kind === "owner_summary" ? "Owner daily summary" : "Daily results");

  const supabase = await createClient();
  const { error } = await supabase.from("report_schedules").insert({
    name, kind, client_id: kind === "client_daily" ? client : null, recipients, send_time: time, days, send_on: onApproval ? "approval" : "time",
  });
  revalidatePath("/reports");
  finish("/reports", error?.message, onApproval ? "Report created. It goes out as soon as the client's shifts for a day are closed and approved." : "Report created. It sends itself from now on.");
}

export async function toggleSchedule(id: string, on: boolean): Promise<void> {
  await requireArea("reports", true);
  const supabase = await createClient();
  const { error } = await supabase.from("report_schedules").update({ is_on: on }).eq("id", id);
  revalidatePath("/reports");
  finish("/reports", error?.message);
}

export async function deleteSchedule(id: string): Promise<void> {
  await requireArea("reports", true);
  const supabase = await createClient();
  const { error } = await supabase.from("report_schedules").delete().eq("id", id);
  revalidatePath("/reports");
  finish("/reports", error?.message, "Report deleted.");
}

export async function sendNow(id: string): Promise<void> {
  const viewer = await requireArea("reports", true);
  const supabase = await createClient();
  const { data } = await supabase.from("report_schedules").select("*").eq("id", id).maybeSingle();
  const schedule = data as Schedule | null;
  if (!schedule) finish("/reports", "That report no longer exists.");
  if (schedule.kind === "owner_summary" && viewer.role !== "owner") finish("/reports", "Only the owner can send the owner summary.");
  const { today } = await getBasics();

  let subject = schedule.name;
  let problem: string | null;
  try {
    const built = await buildReport(schedule, "user", env.appUrl, today);
    subject = built.subject;
    problem = await deliver(built, schedule.recipients);
  } catch (e) {
    problem = (e as Error).message;
  }
  await supabase.from("report_sends").insert({
    schedule_id: id, business_date: today, recipients: schedule.recipients, subject, status: problem ? "failed" : "sent", error: problem,
  });
  revalidatePath("/reports");
  finish("/reports", problem ? `Could not send: ${problem}` : null, `Sent to ${schedule.recipients.join(", ")}.`);
}
