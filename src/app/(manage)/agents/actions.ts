"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireArea } from "@/lib/auth";
import { field, finish } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; ok?: string };

const time = z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/, "Enter times as HH:MM.")]);

const detailsSchema = z.object({
  phone: z.string().trim().max(40),
  daily_limit_hours: z.union([z.literal(""), z.coerce.number().gt(0, "The daily limit must be more than 0.").max(24)]),
  shift_start: time,
  shift_end: time,
  shift_days: z.array(z.coerce.number().int().min(1).max(7)),
  team_lead_id: z.union([z.literal(""), z.uuid()]),
  client_id: z.union([z.literal(""), z.literal("new"), z.uuid()]),
  new_client: z.string().trim().max(120),
});

export async function saveAgent(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireArea("agents", true);
  const parsed = detailsSchema.safeParse({ ...Object.fromEntries(form), shift_days: form.getAll("shift_days") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const supabase = await createClient();

  let clientId: string | null = v.client_id === "" || v.client_id === "new" ? null : v.client_id;
  if (v.client_id === "new") {
    if (!v.new_client) return { error: "Enter the new client's name." };
    const { data: found } = await supabase.from("clients").select("id").ilike("name", v.new_client).maybeSingle();
    if (found) clientId = found.id;
    else {
      const { data, error } = await supabase.from("clients").insert({ name: v.new_client }).select("id").single();
      if (error) return { error: error.message };
      clientId = data.id;
    }
  }

  const { data, error } = await supabase.from("agents").update({
    phone: v.phone || null,
    daily_limit_hours: v.daily_limit_hours === "" ? null : v.daily_limit_hours,
    shift_start: v.shift_start || null,
    shift_end: v.shift_end || null,
    shift_days: [...new Set(v.shift_days)].sort((a, b) => a - b),
    team_lead_id: v.team_lead_id || null,
  }).eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "You cannot change this agent." };

  const assign = await supabase.rpc("set_agent_client", { p_agent: id, p_client: clientId });
  if (assign.error) return { error: assign.error.message };

  revalidatePath("/agents", "layout");
  redirect(`/agents/${id}`);
}

const BACK = /^\/(agents|clients)(\/[0-9a-f-]{36})?$/;

/** Puts an agent on a client, moves them to another one, or takes them off. Applies from today. */
export async function assignClient(id: string, back: string, form: FormData): Promise<void> {
  await requireArea("agents", true);
  const path = BACK.test(back) ? back : "/agents";
  const client = field(form, "client_id");
  const parsed = z.union([z.literal(""), z.uuid()]).safeParse(client);
  if (!parsed.success || !z.uuid().safeParse(id).success) finish(path, "Choose an agent and a client from the list.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_agent_client", { p_agent: id, p_client: client || null });
  if (error) finish(path, error.message);
  const [{ data: agent }, { data: to }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", id).maybeSingle(),
    client ? supabase.from("clients").select("name").eq("id", client).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  revalidatePath("/agents", "layout");
  revalidatePath("/clients", "layout");
  revalidatePath("/today");
  finish(path, null, to ? `${agent?.full_name ?? "The agent"} now works for ${to.name}.` : `${agent?.full_name ?? "The agent"} has no client now.`);
}

/** The same, from the client's page, where the agent is what is chosen. */
export async function addToClient(client: string, form: FormData): Promise<void> {
  const agent = field(form, "agent_id");
  const choice = new FormData();
  choice.set("client_id", client);
  await assignClient(agent, `/clients/${client}`, choice);
}

const paySchema = z.object({
  hourly_rate_egp: z.union([z.literal(""), z.coerce.number().min(0, "The rate cannot be negative.").max(100000)]),
  payout_method: z.string().trim().max(120),
  starts: z.enum(["next", "now"]).default("next"),
});

/**
 * Pay. A rate belongs to a whole pay period: a change starts with the next period
 * unless "this pay period" is chosen. A first rate always covers the current period.
 */
export async function savePay(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireArea("payroll", true);
  const parsed = paySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const [{ data: now }, payout] = await Promise.all([
    supabase.from("agent_rate_now").select("hourly_rate_egp, next_rate_egp").eq("agent_id", id).maybeSingle(),
    supabase.from("agent_pay").upsert({ agent_id: id, payout_method: parsed.data.payout_method || null }, { onConflict: "agent_id" }),
  ]);
  if (payout.error) return { error: payout.error.message };

  const rate = parsed.data.hourly_rate_egp;
  let note = "Saved.";
  if (rate !== "") {
    const current = now?.hourly_rate_egp == null ? null : Number(now.hourly_rate_egp);
    const waiting = now?.next_rate_egp == null ? null : Number(now.next_rate_egp);
    const changed = parsed.data.starts === "now" ? rate !== current || waiting !== null : rate !== (waiting ?? current);
    if (changed) {
      const { data: from, error } = await supabase.rpc("set_agent_rate", { p_agent: id, p_rate: rate, p_this_period: parsed.data.starts === "now" });
      if (error) return { error: error.message };
      note = `Saved. The rate of ${rate} EGP applies from ${from}.`;
    }
  }
  revalidatePath("/agents", "layout");
  revalidatePath("/payroll");
  return { ok: note };
}

export async function setLogin(id: string, on: boolean): Promise<void> {
  await requireArea("agents", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_agent_login", { p_agent: id, p_on: on });
  revalidatePath("/agents", "layout");
  redirect(error ? `/agents/${id}?error=${encodeURIComponent(error.message)}` : `/agents/${id}`);
}

export async function addNote(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireArea("agents", true);
  const body = String(form.get("body") ?? "").trim();
  if (!body) return { error: "Write the note first." };
  if (body.length > 2000) return { error: "Keep the note under 2000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("agent_notes").insert({ agent_id: id, body });
  if (error) return { error: error.message };
  revalidatePath(`/agents/${id}`);
  return { ok: "Note added." };
}
