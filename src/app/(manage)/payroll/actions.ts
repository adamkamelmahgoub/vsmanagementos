"use server";

import { revalidatePath } from "next/cache";
import { requireArea } from "@/lib/auth";
import { sendPayslip, type PayslipData } from "@/lib/email";
import { field, finish, numberField } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";
import { rangeLabel } from "@/lib/time";

const back = (period: string) => `/payroll?period=${period}`;

export async function approve(agent: string, period: string): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_payroll", { p_agent: agent, p_start: period });
  revalidatePath("/payroll");
  finish(back(period), error?.message);
}

export async function approveEveryone(period: string): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { data } = await supabase.rpc("payroll_overview", { p_start: period });
  const open = ((data ?? []) as { agent_id: string; status: string; seconds: number; total_egp: number }[])
    .filter((r) => r.status === "to_check" && (Number(r.seconds) > 0 || Number(r.total_egp) !== 0));
  const results = await Promise.all(open.map((r) => supabase.rpc("approve_payroll", { p_agent: r.agent_id, p_start: period })));
  const failed = results.filter((r) => r.error);
  revalidatePath("/payroll");
  finish(back(period),
    failed.length ? `${failed.length} could not be approved. First problem: ${failed[0].error!.message}` : null,
    open.length ? `Approved ${open.length}.` : "Nothing to approve.");
}

export async function reopen(agent: string, period: string): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_payroll", { p_agent: agent, p_start: period });
  revalidatePath("/payroll");
  finish(back(period), error?.message);
}

/** Records the payment (made outside the app), creates the payslip and emails it. */
export async function markPaid(agent: string, period: string, form: FormData): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { data: slipId, error } = await supabase.rpc("mark_paid", {
    p_agent: agent, p_start: period, p_method: field(form, "method"), p_paid_on: field(form, "paid_on") || null,
  });
  if (error) finish(back(period), error.message);

  const [{ data: slip }, { data: person }] = await Promise.all([
    supabase.from("payslips").select("id, data, period_start, period_end").eq("id", slipId).maybeSingle(),
    supabase.from("profiles").select("email").eq("id", agent).maybeSingle(),
  ]);
  let note = "Marked as paid.";
  if (slip && person?.email) {
    try {
      await sendPayslip(person.email, slip.data as PayslipData, rangeLabel(slip.period_start, slip.period_end));
      await supabase.from("payslips").update({ emailed_at: new Date().toISOString() }).eq("id", slip.id);
      note = "Marked as paid. The payslip was emailed.";
    } catch (e) {
      console.error("[payroll] payslip email failed", e);
      note = "Marked as paid. The payslip could not be emailed, but the agent can see it in the app.";
    }
  }
  revalidatePath("/payroll");
  finish(back(period), null, note);
}

export async function addAdjustment(period: string, form: FormData): Promise<void> {
  await requireArea("payroll", true);
  const amount = numberField(form, "amount");
  const agent = field(form, "agent");
  const note = field(form, "note");
  if (!agent) finish(back(period), "Choose an agent.");
  if (!amount || amount <= 0) finish(back(period), "Enter an amount above zero.");
  if (!note) finish(back(period), "Say what it is for. The agent sees this on their payslip.");
  const supabase = await createClient();
  const { error } = await supabase.from("payroll_adjustments").insert({
    agent_id: agent, period_start: period, kind: field(form, "kind") === "deduction" ? "deduction" : "bonus", amount_egp: amount, note,
  });
  revalidatePath("/payroll");
  finish(back(period), error?.message, "Added.");
}

export async function removeAdjustment(id: string, period: string): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { error } = await supabase.from("payroll_adjustments").delete().eq("id", id);
  revalidatePath("/payroll");
  finish(back(period), error?.message);
}

export async function addRule(period: string, form: FormData): Promise<void> {
  await requireArea("payroll", true);
  const amount = numberField(form, "amount");
  const name = field(form, "name");
  const metric = field(form, "metric");
  if (!name) finish(back(period), "Give the rule a name.");
  if (!metric) finish(back(period), "Choose the metric the rule looks at.");
  if (!amount || amount <= 0) finish(back(period), "Enter an amount above zero.");
  const supabase = await createClient();
  const { error } = await supabase.from("bonus_rules").insert({
    name, metric_id: metric, amount_egp: amount, kind: field(form, "kind") === "per_unit" ? "per_unit" : "top_per_week",
  });
  revalidatePath("/payroll");
  finish(back(period), error?.message, "Rule added.");
}

export async function toggleRule(id: string, on: boolean, period: string): Promise<void> {
  await requireArea("payroll", true);
  const supabase = await createClient();
  const { error } = await supabase.from("bonus_rules").update({ is_active: on }).eq("id", id);
  revalidatePath("/payroll");
  finish(back(period), error?.message);
}
