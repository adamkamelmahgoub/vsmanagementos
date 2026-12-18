"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArea } from "@/lib/auth";
import { field, finish, numberField } from "@/lib/flash";
import { checkFormula } from "@/lib/formula";
import type { Dimension } from "@/lib/metric-math";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

export type FormState = { error?: string };

const slug = (text: string) => {
  const s = text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return /^[a-z]/.test(s) ? s : s ? `m_${s}` : "";
};

/** "Lead source: Hatch, LSA" on each line becomes a breakdown with its choices. */
function parseDimensions(text: string): Dimension[] | string {
  const out: Dimension[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [label, rest = ""] = line.split(":");
    const options = [...new Set(rest.split(",").map((o) => o.trim()).filter(Boolean))];
    const key = slug(label ?? "");
    if (!key) return `"${line}" needs a name before the colon.`;
    if (options.length < 2) return `"${label.trim()}" needs at least two choices, separated by commas.`;
    if (out.some((d) => d.key === key)) return `"${label.trim()}" is listed twice.`;
    out.push({ key, label: label.trim(), options });
  }
  return out;
}

export async function saveMetric(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  await requireArea("metrics", true);
  const name = field(form, "name");
  if (!name) return { error: "Give the metric a name." };
  const key = slug(field(form, "key") || name);
  if (!key) return { error: "The short name needs at least one letter." };
  const fill = field(form, "fill");
  if (!["agent", "manager", "calculated"].includes(fill)) return { error: "Choose who fills it in." };
  const kind = field(form, "kind");
  if (!["number", "money", "percent", "duration"].includes(kind)) return { error: "Choose a kind." };
  const dimensions = fill === "calculated" ? [] : parseDimensions(field(form, "dimensions"));
  if (typeof dimensions === "string") return { error: dimensions };
  const targets = { target_day: numberField(form, "target_day"), target_week: numberField(form, "target_week"), target_month: numberField(form, "target_month") };
  if (Object.values(targets).some((t) => t !== null && t < 0)) return { error: "A target cannot be negative." };

  const supabase = await createClient();
  let scope = field(form, "scope");
  let client_id: string | null = field(form, "client_id") || null;
  let agent_id: string | null = field(form, "agent_id") || null;
  if (id) {
    const { data: existing } = await supabase.from("metric_definitions").select("scope, client_id, agent_id").eq("id", id).maybeSingle();
    if (!existing) return { error: "That metric no longer exists." };
    ({ scope, client_id, agent_id } = existing);
  } else {
    if (!["company", "client", "agent"].includes(scope)) return { error: "Choose what the metric belongs to." };
    if (scope !== "client") client_id = null;
    if (scope !== "agent") agent_id = null;
    if (scope === "client" && !client_id) return { error: "Choose the client." };
    if (scope === "agent" && !agent_id) return { error: "Choose the agent." };
  }

  // Formulas can use the other metrics in the same set.
  let peers = supabase.from("metric_definitions").select("id, key").eq("is_archived", false);
  peers = client_id ? peers.eq("client_id", client_id) : agent_id ? peers.eq("agent_id", agent_id) : peers.eq("scope", "company");
  const { data: others } = await peers;
  const taken = (others ?? []).filter((o) => o.id !== id);
  if (taken.some((o) => o.key === key)) return { error: `Another metric in this set already uses the short name "${key}".` };
  const formula = fill === "calculated" ? field(form, "formula").toLowerCase() : null;
  if (formula !== null) {
    const problem = checkFormula(formula, taken.map((o) => o.key));
    if (problem) return { error: problem };
  }

  const values = {
    key, name, kind, fill, formula, dimensions, ...targets,
    show_agent: form.get("show_agent") === "on", show_client: form.get("show_client") === "on", show_today: form.get("show_today") === "on",
  };
  const result = id
    ? await supabase.from("metric_definitions").update(values).eq("id", id).select("id")
    : await supabase.from("metric_definitions").insert({ ...values, scope, client_id, agent_id, position: (others ?? []).length + 1 }).select("id");
  if (result.error) return { error: result.error.message };
  if (!result.data?.length) return { error: "You cannot change this metric." };
  revalidatePath("/metrics", "layout");
  redirect(client_id ? `/metrics?client=${client_id}` : "/metrics");
}

export async function archiveMetric(id: string, archived: boolean): Promise<void> {
  await requireArea("metrics", true);
  const supabase = await createClient();
  const { error } = await supabase.from("metric_definitions").update({ is_archived: archived }).eq("id", id);
  revalidatePath("/metrics", "layout");
  finish(archived ? "/metrics" : "/metrics?archived=1", error?.message, archived ? "Archived. Its history is kept." : "Brought back.");
}

/** Swaps a metric with its neighbour in the same set. */
export async function moveMetric(id: string, other: string, back: string): Promise<void> {
  await requireArea("metrics", true);
  const supabase = await createClient();
  const { data } = await supabase.from("metric_definitions").select("id, position").in("id", [id, other]);
  const a = data?.find((m) => m.id === id);
  const b = data?.find((m) => m.id === other);
  if (a && b) {
    const [pa, pb] = a.position === b.position ? [b.position + 1, b.position] : [b.position, a.position];
    await Promise.all([
      supabase.from("metric_definitions").update({ position: pa }).eq("id", a.id),
      supabase.from("metric_definitions").update({ position: pb }).eq("id", b.id),
    ]);
  }
  revalidatePath("/metrics", "layout");
  redirect(back);
}

/** Owner or manager entry: sets today's total for a metric they fill in themselves. */
export async function enterTotal(metric: string, back: string, form: FormData): Promise<void> {
  await requireArea("metrics", true);
  const total = numberField(form, "total");
  if (total === null || total < 0) finish(back, "Enter a number of zero or more.");
  const { today } = await getBasics();
  const date = field(form, "date") || today;
  const supabase = await createClient();
  const { error } = await supabase.rpc("enter_metric", { p_metric: metric, p_agent: null, p_date: date, p_total: total, p_dims: {}, p_note: null });
  revalidatePath("/metrics", "layout");
  finish(back, error?.message, "Saved.");
}
