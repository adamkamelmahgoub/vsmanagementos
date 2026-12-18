"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireViewer } from "@/lib/auth";
import { addDays } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { zonedToUtc } from "@/lib/time";

type ClockAction = "clock_in" | "clock_out" | "break_start" | "break_end";

/** The clock. The server records the time; nothing from the device is sent. */
export async function clock(action: ClockAction): Promise<void> {
  await requireViewer();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(action);
  revalidatePath("/agent", "layout");
  if (error) redirect(`/agent?error=${encodeURIComponent(error.message)}`);
  if (data === "missed" || data === "missed_previous") redirect(`/agent?missed=${data}`);
  redirect("/agent");
}

export type FormState = { error?: string };

const schema = z.object({
  date: z.iso.date("Choose the day."),
  note: z.string().trim().min(1, "Say what needs fixing.").max(500),
  clock_in: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/)]),
  clock_out: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/)]),
});

export async function askForFix(_prev: FormState, form: FormData): Promise<FormState> {
  await requireViewer();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const { timeZone } = await getBasics();
  const inAt = v.clock_in ? zonedToUtc(v.date, v.clock_in, timeZone) : null;
  const outDate = v.clock_in && v.clock_out && v.clock_out <= v.clock_in ? addDays(v.date, 1) : v.date;
  const outAt = v.clock_out ? zonedToUtc(outDate, v.clock_out, timeZone) : null;

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_fix", {
    p_date: v.date, p_note: v.note, p_in: inAt?.toISOString() ?? null, p_out: outAt?.toISOString() ?? null,
  });
  if (error) return { error: error.message };
  revalidatePath("/agent", "layout");
  redirect("/agent/hours?asked=1");
}

/** One change to one of the agent's numbers. The database checks it is theirs and keeps every change. */
export async function logNumber(metric: string, delta: number, dims: Record<string, string>, note: string): Promise<{ error?: string; total?: number }> {
  await requireViewer();
  if (!Number.isFinite(delta) || delta === 0) return { error: "Nothing to add." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("log_metric", { p_metric: metric, p_delta: delta, p_dims: dims ?? {}, p_note: note || null });
  if (error) return { error: error.message };
  return { total: Number(data) };
}
