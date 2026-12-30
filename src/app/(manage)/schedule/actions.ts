"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { field, finish } from "@/lib/flash";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { dayLabel } from "@/lib/time";

const TIME = /^\d{2}:\d{2}$/;

/** Gives, changes, takes away or resets one agent's shift on one day. The database decides who may. */
export async function planShift(agent: string, date: string, form: FormData): Promise<void> {
  await requireStaff();
  if (!z.uuid().safeParse(agent).success || !z.iso.date().safeParse(date).success) finish("/schedule", "Choose a day in the schedule.");
  const week = `/schedule?week=${addDays(date, 1 - isoWeekday(date))}`;
  const here = `${week}&agent=${agent}&date=${date}`;
  const what = field(form, "what");
  const start = field(form, "start"), end = field(form, "end");
  if (what === "shift" && (!TIME.test(start) || !TIME.test(end))) finish(here, "Enter when the shift starts and ends.");

  const supabase = await createClient();
  const { error } = what === "usual"
    ? await supabase.rpc("clear_shift", { p_agent: agent, p_date: date })
    : await supabase.rpc("set_shift", {
        p_agent: agent, p_date: date, p_off: what !== "shift",
        p_start: what === "shift" ? start : null, p_end: what === "shift" ? end : null, p_note: field(form, "note").slice(0, 200) || null,
      });
  if (error) finish(here, error.code === "PGRST202" ? "The database is missing the schedule update, so shifts cannot be changed yet." : error.message);
  for (const path of ["/schedule", "/hours", "/today"]) revalidatePath(path);
  revalidatePath("/agents", "layout");
  revalidatePath("/agent", "layout");
  finish(week, null, what === "usual" ? `${dayLabel(date)} is back to the usual shift.` : what === "shift" ? `Shift saved for ${dayLabel(date)}.` : `The shift on ${dayLabel(date)} was taken away.`);
}
