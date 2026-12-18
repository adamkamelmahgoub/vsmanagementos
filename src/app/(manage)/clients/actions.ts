"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArea } from "@/lib/auth";
import { env } from "@/lib/env";
import { field, finish, numberField } from "@/lib/flash";
import { buildReport, deliver } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

export async function addClient(form: FormData): Promise<void> {
  await requireArea("clients", true);
  const name = field(form, "name");
  if (!name) finish("/clients", "Enter the client's name.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("clients").insert({ name }).select("id").maybeSingle();
  if (error || !data) finish("/clients", error?.code === "23505" ? "There is already a client with that name." : error?.message ?? "Could not add the client.");
  revalidatePath("/clients");
  redirect(`/clients/${data.id}/edit`);
}

export async function saveClient(id: string, form: FormData): Promise<void> {
  await requireArea("clients", true);
  const back = `/clients/${id}/edit`;
  const name = field(form, "name");
  if (!name) finish(back, "Enter the client's name.");
  const rate = numberField(form, "bill_rate_usd");
  if (rate !== null && rate < 0) finish(back, "The bill rate cannot be negative.");
  const slug = field(form, "public_slug").toLowerCase() || null;
  if (slug && !/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) finish(back, "The page address can use small letters, numbers and dashes only.");
  const publicPage = form.get("public_page") === "on";
  if (publicPage && !slug) finish(back, "Give the public page an address before switching it on.");
  const email = field(form, "contact_email").toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) finish(back, "That contact email does not look right.");

  const supabase = await createClient();
  const [a, b] = await Promise.all([
    supabase.from("clients").update({ name, is_active: form.get("is_active") === "on" }).eq("id", id).select("id"),
    supabase.from("client_details").update({
      contact_name: field(form, "contact_name") || null, contact_email: email || null, service: field(form, "service") || null,
      bill_rate_usd: rate, start_date: field(form, "start_date") || null, next_date: field(form, "next_date") || null,
      next_move: field(form, "next_move") || null, script_notes: field(form, "script_notes") || null,
      public_slug: slug, public_page: publicPage,
    }).eq("client_id", id).select("client_id"),
  ]);
  const error = a.error ?? b.error;
  if (error) finish(back, error.code === "23505" ? "That name or page address is already used by another client." : error.message);
  if (!a.data?.length || !b.data?.length) finish(back, "You cannot change this client.");
  revalidatePath("/clients", "layout");
  finish(`/clients/${id}`, null, "Saved.");
}

export async function toggleTask(id: string, client: string, done: boolean): Promise<void> {
  await requireArea("clients", true);
  const supabase = await createClient();
  const { error } = await supabase.from("client_tasks").update({ is_done: done }).eq("id", id);
  revalidatePath(`/clients/${client}`);
  finish(`/clients/${client}`, error?.message);
}

export async function addTask(client: string, form: FormData): Promise<void> {
  await requireArea("clients", true);
  const label = field(form, "label");
  if (!label) finish(`/clients/${client}`, "Write what needs doing.");
  const supabase = await createClient();
  const { error } = await supabase.from("client_tasks").insert({ client_id: client, label, position: 100 });
  revalidatePath(`/clients/${client}`);
  finish(`/clients/${client}`, error?.message);
}

export async function removeTask(id: string, client: string): Promise<void> {
  await requireArea("clients", true);
  const supabase = await createClient();
  const { error } = await supabase.from("client_tasks").delete().eq("id", id);
  revalidatePath(`/clients/${client}`);
  finish(`/clients/${client}`, error?.message);
}

/** Emails today's results to the client's contact straight away. */
export async function sendResults(client: string): Promise<void> {
  await requireArea("reports", true);
  const back = `/clients/${client}`;
  const supabase = await createClient();
  const { data } = await supabase.from("client_details").select("contact_email").eq("client_id", client).maybeSingle();
  if (!data?.contact_email) finish(back, "Add the client's contact email first.");
  const { today } = await getBasics();
  let problem: string | null;
  try {
    problem = await deliver(await buildReport({ kind: "client_daily", client_id: client }, "user", env.appUrl, today), [data.contact_email]);
  } catch (e) {
    problem = (e as Error).message;
  }
  finish(back, problem, `Results sent to ${data.contact_email}.`);
}
