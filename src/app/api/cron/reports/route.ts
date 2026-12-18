import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { businessDate, isoWeekday } from "@/lib/pay-period";
import { sendScheduled, type Schedule } from "@/lib/reports";
import { createAdminClient } from "@/lib/supabase/admin";
import { clockTime } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function allowed(request: NextRequest): boolean {
  if (!env.cronSecret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.cronSecret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * The scheduled sender. Vercel Cron calls this with the CRON_SECRET; nothing else can.
 * It sends every timed report that is switched on, due today, past its send time and not yet sent today.
 * Reports set to go out on approval are sent by the approval itself, not from here.
 * Running it again changes nothing, so a retry never sends a report twice.
 */
export async function GET(request: NextRequest) {
  if (!allowed(request)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  const admin = createAdminClient();
  const { data: settings } = await admin.from("settings").select("timezone").maybeSingle();
  const timeZone = settings?.timezone ?? "Africa/Cairo";
  const now = new Date();
  const today = businessDate(now, timeZone);
  const time = clockTime(now, timeZone);

  const { data } = await admin.from("report_schedules").select("*").eq("is_on", true);
  const due = ((data ?? []) as Schedule[]).filter((s) =>
    s.send_on !== "approval" && s.days.includes(isoWeekday(today)) && s.send_time.slice(0, 5) <= time && (s.last_sent_on ?? "") < today);

  const results = await Promise.all(due.map((s) => sendScheduled(s, today, null)));

  return NextResponse.json({ today, time, due: due.length, results });
}
