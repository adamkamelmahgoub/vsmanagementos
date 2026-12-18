"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireArea } from "@/lib/auth";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { zonedToUtc } from "@/lib/time";

export type FormState = { error?: string };

const schema = z.object({
  agent: z.uuid(),
  date: z.iso.date(),
  request: z.union([z.literal(""), z.uuid()]),
  intent: z.enum(["save", "clear", "absent", "decline"]),
  clock_in: z.string(),
  clock_out: z.string(),
  break_minutes: z.union([z.literal(""), z.coerce.number().int().min(0).max(1440)]),
  note: z.string().trim(),
});

const TIME = /^\d{2}:\d{2}$/;

/** One form, four outcomes: save the times, set no hours, mark absent, or decline the agent's request. */
export async function fixDay(_prev: FormState, form: FormData): Promise<FormState> {
  await requireArea("hours", true);
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Something in the form is not valid. Check the times." };
  const v = parsed.data;
  if (!v.note) return { error: v.intent === "decline" ? "Say why, so the agent knows." : "A note is required for every correction." };

  const supabase = await createClient();
  const { timeZone } = await getBasics();
  const request = v.request || null;
  let error: { message: string } | null = null;

  if (v.intent === "decline") {
    if (!request) return { error: "There is no request to decline." };
    ({ error } = await supabase.rpc("decline_fix", { p_request: request, p_note: v.note }));
  } else if (v.intent === "save") {
    if (!TIME.test(v.clock_in) || !TIME.test(v.clock_out)) return { error: "Enter both the clock in and clock out times." };
    // A clock out at or before the clock in means the shift ended after midnight.
    const outDate = v.clock_out <= v.clock_in ? addDays(v.date, 1) : v.date;
    ({ error } = await supabase.rpc("save_day", {
      p_agent: v.agent, p_date: v.date,
      p_in: zonedToUtc(v.date, v.clock_in, timeZone).toISOString(),
      p_out: zonedToUtc(outDate, v.clock_out, timeZone).toISOString(),
      p_break_minutes: v.break_minutes === "" ? 0 : v.break_minutes,
      p_note: v.note, p_request: request,
    }));
  } else {
    ({ error } = await supabase.rpc("save_day", {
      p_agent: v.agent, p_date: v.date, p_in: null, p_out: null, p_break_minutes: 0, p_note: v.note, p_request: request,
    }));
    if (!error && v.intent === "absent") {
      ({ error } = await supabase.rpc("set_absent", { p_agent: v.agent, p_date: v.date, p_absent: true, p_note: v.note }));
    }
    if (!error && v.intent === "clear") {
      ({ error } = await supabase.rpc("set_absent", { p_agent: v.agent, p_date: v.date, p_absent: false, p_note: null }));
    }
  }
  if (error) return { error: error.message };

  revalidatePath("/hours", "layout");
  revalidatePath("/agents", "layout");
  redirect(`/hours?week=${addDays(v.date, 1 - isoWeekday(v.date))}`);
}

export async function approveWeek(weekStart: string): Promise<void> {
  await requireArea("hours", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_week", { p_week_start: weekStart });
  revalidatePath("/hours", "layout");
  redirect(`/hours?week=${weekStart}${error ? `&error=${encodeURIComponent(error.message)}` : ""}`);
}

export async function unlockWeek(weekStart: string): Promise<void> {
  await requireArea("hours", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("unlock_week", { p_week_start: weekStart });
  revalidatePath("/hours", "layout");
  redirect(`/hours?week=${weekStart}${error ? `&error=${encodeURIComponent(error.message)}` : ""}`);
}
