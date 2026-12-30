"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArea } from "@/lib/auth";
import { sendInvite } from "@/lib/email";
import { field, finish } from "@/lib/flash";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER = ["applied", "interview", "trial"] as const;

function candidateFields(form: FormData) {
  return {
    full_name: field(form, "full_name"), email: field(form, "email").toLowerCase() || null, phone: field(form, "phone") || null,
    role: field(form, "role") || "Agent", notes: field(form, "notes") || null,
  };
}

export async function addCandidate(form: FormData): Promise<void> {
  await requireArea("hiring", true);
  const values = candidateFields(form);
  if (!values.full_name) finish("/hiring", "Enter the candidate's name.");
  if (values.email && !EMAIL.test(values.email)) finish("/hiring", "That email does not look right.");
  const supabase = await createClient();
  const { error } = await supabase.from("candidates").insert(values);
  revalidatePath("/hiring");
  finish("/hiring", error?.message, "Candidate added.");
}

export async function saveCandidate(id: string, form: FormData): Promise<void> {
  await requireArea("hiring", true);
  const values = candidateFields(form);
  if (!values.full_name) finish(`/hiring/${id}`, "Enter the candidate's name.");
  if (values.email && !EMAIL.test(values.email)) finish(`/hiring/${id}`, "That email does not look right.");
  const supabase = await createClient();
  const { error } = await supabase.from("candidates").update(values).eq("id", id);
  revalidatePath("/hiring", "layout");
  finish(error ? `/hiring/${id}` : "/hiring", error?.message, "Saved.");
}

export async function moveCandidate(id: string, to: "forward" | "back" | "rejected" | "reopen"): Promise<void> {
  await requireArea("hiring", true);
  const supabase = await createClient();
  const { data } = await supabase.from("candidates").select("stage").eq("id", id).maybeSingle();
  if (!data) finish("/hiring", "That candidate no longer exists.");
  const at = ORDER.indexOf(data.stage as (typeof ORDER)[number]);
  const stage = to === "rejected" ? "rejected" : to === "reopen" ? "applied" : ORDER[Math.max(0, Math.min(ORDER.length - 1, at + (to === "forward" ? 1 : -1)))];
  const { error } = await supabase.from("candidates").update({ stage }).eq("id", id);
  revalidatePath("/hiring");
  finish("/hiring", error?.message);
}

/**
 * Hiring: creates the person's login and agent profile, emails them how to log in,
 * and moves them to Hired. The login can only be created by the server; the profile
 * is written as the signed-in user so permissions and the audit log apply.
 */
export async function hire(id: string): Promise<void> {
  const viewer = await requireArea("hiring", true);
  const supabase = await createClient();
  const { data: c } = await supabase.from("candidates").select("full_name, email, stage, agent_id").eq("id", id).maybeSingle();
  if (!c) finish("/hiring", "That candidate no longer exists.");
  if (c.stage === "hired") finish("/hiring", "Already hired.");
  if (!c.email || !EMAIL.test(c.email)) finish(`/hiring/${id}`, "Add this person's email first. Their login code is sent to it.");

  const admin = createAdminClient();
  const { data: existing } = await admin.from("profiles").select("id").eq("email", c.email).maybeSingle();
  if (existing) finish(`/hiring/${id}`, "That email already has a login. Use a different email, or manage the person under Users.");

  const created = await admin.auth.admin.createUser({ email: c.email, email_confirm: true });
  if (created.error || !created.data.user) finish(`/hiring/${id}`, created.error?.message ?? "Could not create the login.");
  const agentId = created.data.user.id;
  const inserted = await supabase.from("profiles").insert({ id: agentId, email: c.email, full_name: c.full_name, role: "agent" });
  if (inserted.error) {
    await admin.auth.admin.deleteUser(agentId);
    finish(`/hiring/${id}`, inserted.error.message);
  }
  const moved = await supabase.from("candidates").update({ stage: "hired", agent_id: agentId }).eq("id", id);
  if (moved.error) finish(`/hiring/${id}`, moved.error.message);

  let sent = true;
  try { await sendInvite(c.email, c.full_name, viewer.name); } catch (e) { console.error("[hiring] invite email failed", e); sent = false; }
  revalidatePath("/hiring");
  revalidatePath("/agents", "layout");
  if (viewer.can("agents", true)) redirect(`/agents/${agentId}/edit?invited=${sent ? "sent" : "failed"}`);
  finish("/hiring", null, sent ? `${c.full_name} is hired. Their login email is on its way.` : `${c.full_name} is hired, but the login email could not be sent. Resend it from Users.`);
}
