"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; ok?: string };

const schema = z.object({
  company_name: z.string().trim().min(1, "Enter the company name.").max(120),
  timezone: z.string().trim().min(1, "Choose a time zone."),
  pay_period_anchor: z.iso.date("Enter the first day of the first pay period."),
  pay_period_days: z.coerce.number().int().min(1, "A pay period is at least 1 day.").max(62),
  workdays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one workday."),
  default_daily_limit_hours: z.coerce.number().gt(0, "The daily limit must be more than 0.").max(24),
  egp_per_usd: z.union([z.literal(""), z.coerce.number().gt(0, "The exchange rate must be more than 0.")]),
  idle_minutes: z.coerce.number().int().min(5, "The idle limit is at least 5 minutes.").max(240),
  commission_percent: z.coerce.number().min(0, "Commission cannot be negative.").max(100),
  invoice_due_days: z.coerce.number().int().min(0).max(120),
  email_from_name: z.string().trim().min(1, "Enter the sender name.").max(80),
  email_from_address: z.string().trim().toLowerCase().pipe(z.email("Enter a valid sender address.")),
});

export async function saveSettings(_prev: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const parsed = schema.safeParse({ ...Object.fromEntries(form), workdays: form.getAll("workdays") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("settings")
    .update({
      ...v,
      workdays: [...new Set(v.workdays)].sort((a, b) => a - b),
      egp_per_usd: v.egp_per_usd === "" ? null : v.egp_per_usd,
    })
    .eq("id", true)
    .select("id");
  if (error) return { error: /time zone/.test(error.message) ? "That time zone is not recognised." : error.message };
  if (!data?.length) return { error: "Only the owner can change settings." };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
