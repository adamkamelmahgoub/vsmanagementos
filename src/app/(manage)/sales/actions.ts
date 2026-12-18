"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArea } from "@/lib/auth";
import { field, finish, numberField } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

const STAGES = ["new_lead", "audit_booked", "proposal_sent"] as const;

function dealFields(form: FormData) {
  const value = numberField(form, "monthly_value_usd") ?? 0;
  return {
    company: field(form, "company"), contact_name: field(form, "contact_name") || null,
    contact_email: field(form, "contact_email").toLowerCase() || null, monthly_value_usd: value,
    caller_id: field(form, "caller_id") || null, notes: field(form, "notes") || null,
  };
}

export async function addDeal(form: FormData): Promise<void> {
  await requireArea("sales", true);
  const values = dealFields(form);
  if (!values.company) finish("/sales", "Enter the company name.");
  if (values.monthly_value_usd < 0) finish("/sales", "The monthly value cannot be negative.");
  const supabase = await createClient();
  const { error } = await supabase.from("deals").insert(values);
  revalidatePath("/sales");
  finish("/sales", error?.message, "Deal added.");
}

export async function saveDeal(id: string, form: FormData): Promise<void> {
  await requireArea("sales", true);
  const values = dealFields(form);
  if (!values.company) finish(`/sales/${id}`, "Enter the company name.");
  if (values.monthly_value_usd < 0) finish(`/sales/${id}`, "The monthly value cannot be negative.");
  const supabase = await createClient();
  const { error } = await supabase.from("deals").update(values).eq("id", id);
  revalidatePath("/sales", "layout");
  finish(error ? `/sales/${id}` : "/sales", error?.message, "Saved.");
}

/** Moves a deal one stage forward or back, or marks it lost or reopens it. Winning has its own action. */
export async function moveDeal(id: string, to: "forward" | "back" | "lost" | "reopen"): Promise<void> {
  await requireArea("sales", true);
  const supabase = await createClient();
  const { data } = await supabase.from("deals").select("stage").eq("id", id).maybeSingle();
  if (!data) finish("/sales", "That deal no longer exists.");
  const at = STAGES.indexOf(data.stage as (typeof STAGES)[number]);
  const stage = to === "lost" ? "lost" : to === "reopen" ? "new_lead" : STAGES[Math.max(0, Math.min(STAGES.length - 1, at + (to === "forward" ? 1 : -1)))];
  const { error } = await supabase.from("deals").update({ stage }).eq("id", id);
  revalidatePath("/sales");
  finish("/sales", error?.message);
}

export async function winDeal(id: string): Promise<void> {
  await requireArea("sales", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("win_deal", { p_deal: id });
  revalidatePath("/sales");
  revalidatePath("/clients");
  finish("/sales", error?.message, "Won. The client was created and the commission worked out.");
}

export async function deleteDeal(id: string): Promise<void> {
  await requireArea("sales", true);
  const supabase = await createClient();
  const { error } = await supabase.from("deals").delete().eq("id", id);
  revalidatePath("/sales");
  if (error) finish(`/sales/${id}`, error.message);
  redirect("/sales");
}

export async function logActivity(form: FormData): Promise<void> {
  await requireArea("sales", true);
  const caller = field(form, "caller_id");
  const dials = numberField(form, "dials") ?? 0;
  const meetings = numberField(form, "meetings") ?? 0;
  if (!caller) finish("/sales", "Choose the caller.");
  if (dials < 0 || meetings < 0 || !Number.isInteger(dials) || !Number.isInteger(meetings)) finish("/sales", "Dials and meetings are whole numbers of zero or more.");
  const { today } = await getBasics();
  const date = field(form, "date") || today;
  if (date > today) finish("/sales", "That day has not happened yet.");
  const supabase = await createClient();
  const { error } = await supabase.from("sales_activity")
    .upsert({ caller_id: caller, business_date: date, dials, meetings }, { onConflict: "caller_id,business_date" });
  revalidatePath("/sales");
  finish("/sales", error?.message, "Saved.");
}

export async function payCommission(id: string): Promise<void> {
  await requireArea("sales", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("pay_commission", { p_commission: id });
  revalidatePath("/sales");
  finish("/sales", error?.message, "Marked as paid.");
}
