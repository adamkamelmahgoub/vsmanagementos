"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireArea, requireOwner, requireStaff } from "@/lib/auth";
import { sendInvite } from "@/lib/email";
import { AREAS, ROLES, switchAllowed, type Role } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; ok?: string };

const inviteSchema = z.object({
  full_name: z.string().trim().min(1, "Enter a name.").max(120),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  role: z.enum(ROLES),
  client_id: z.union([z.literal(""), z.uuid()]).optional(),
});

export async function inviteUser(_prev: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireStaff();
  const parsed = inviteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { full_name, email, role } = parsed.data;
  const client_id = role === "client_viewer" ? parsed.data.client_id || null : null;
  if (role === "client_viewer" && !client_id) return { error: "Choose the client this person belongs to." };
  const viaUsers = viewer.can("users", true);
  const viaAgents = role === "agent" && viewer.can("agents", true) && viewer.role !== "team_lead";
  if (!viaUsers && !viaAgents) return { error: "You cannot add this kind of user." };
  if (role === "owner" && viewer.role !== "owner") return { error: "Only the owner can add another owner." };

  const supabase = await createClient();
  const admin = createAdminClient();
  let id: string;

  // Checked before anything is created, so a refused invite never leaves half an agent behind.
  if (role === "agent") {
    const { error } = await supabase.from("agents").select("id").limit(1);
    if (error) {
      console.error("[users] agents table not readable", error);
      return { error: "Agents cannot be added yet: the database is missing an update. Nothing was created and no email was sent." };
    }
  }

  const { data: existing } = await admin.from("profiles").select("id, status").eq("email", email).maybeSingle();
  if (existing && existing.status !== "removed") return { error: "That email already has a login." };
  if (existing && !viaUsers) return { error: "That email belonged to a removed user. Ask the owner to bring them back in Users." };

  if (existing) {
    // A removed user is brought back, so their history stays in one place.
    id = existing.id;
    const { error } = await supabase.from("profiles").update({ full_name, role, status: "active", client_id }).eq("id", id);
    if (error) return { error: error.message };
  } else {
    // The login itself can only be created by the server; the profile is written
    // as the signed-in user so permissions and the audit log apply.
    const created = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (created.error || !created.data.user) {
      return { error: created.error?.message ?? "Could not create the login." };
    }
    id = created.data.user.id;
    const { error } = await supabase.from("profiles").insert({ id, email, full_name, role, ...(client_id ? { client_id } : {}) });
    if (error) {
      await admin.auth.admin.deleteUser(id);
      return { error: error.message };
    }
  }

  let sent = true;
  try {
    await sendInvite(email, full_name, viewer.name);
  } catch (e) {
    console.error("[users] invite email failed", e);
    sent = false;
  }
  revalidatePath("/users");
  revalidatePath("/agents", "layout");
  const toAgent = role === "agent" && (!viaUsers || form.get("from") === "agents");
  redirect(`${toAgent ? `/agents/${id}/edit` : `/users/${id}`}?invited=${sent ? "sent" : "failed"}`);
}

export async function resendInvite(id: string, from: "users" | "agents"): Promise<void> {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("email, full_name, status, role").eq("id", id).maybeSingle();
  // The same people who may add this user may send the invite again.
  const allowed = viewer.can("users", true)
    || (data?.role === "agent" && viewer.can("agents", true) && viewer.role !== "team_lead");
  if (!allowed) redirect("/today");
  let sent = false;
  if (data?.status === "active") {
    try {
      await sendInvite(data.email, data.full_name, viewer.name);
      sent = true;
    } catch (e) {
      console.error("[users] invite email failed", e);
    }
  }
  redirect(`/${from === "agents" ? "agents" : "users"}/${id}?invited=${sent ? "sent" : "failed"}`);
}

const detailsSchema = z.object({
  full_name: z.string().trim().min(1, "Enter a name.").max(120),
  role: z.enum(ROLES).optional(),
  client_id: z.union([z.literal(""), z.uuid()]).optional(),
});

export async function updateDetails(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireArea("users", true);
  const parsed = detailsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const patch: { full_name: string; role?: Role; client_id?: string | null } = { full_name: parsed.data.full_name };
  if (viewer.role === "owner" && parsed.data.role) patch.role = parsed.data.role;
  // The client link is only sent by the form for client viewers.
  if (parsed.data.client_id !== undefined) patch.client_id = parsed.data.client_id || null;

  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update(patch).eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "You cannot change this user." };
  revalidatePath("/users", "layout");
  return { ok: "Saved." };
}

export async function savePermissions(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const supabase = await createClient();
  const { data: target } = await supabase.from("profiles").select("role").eq("id", id).maybeSingle();
  if (!target) return { error: "User not found." };
  const role = target.role as Role;
  if (role === "owner") return { error: "The owner always has everything." };

  const rows = AREAS.map((area) => {
    const allowed = switchAllowed(role, area);
    const can_edit = allowed && form.get(`edit_${area}`) === "on";
    const can_view = allowed && (can_edit || form.get(`view_${area}`) === "on");
    return { user_id: id, area, can_view, can_edit };
  });
  const { error } = await supabase.from("user_permissions").upsert(rows, { onConflict: "user_id,area" });
  if (error) return { error: error.message };
  revalidatePath("/users", "layout");
  return { ok: "Saved." };
}

export async function resetPermissions(id: string): Promise<void> {
  await requireOwner();
  const supabase = await createClient();
  const { data: target } = await supabase.from("profiles").select("role").eq("id", id).maybeSingle();
  let failed: string | undefined;
  if (target) {
    const { data: defaults } = await supabase
      .from("role_default_permissions").select("area, can_view, can_edit").eq("role", target.role);
    if (defaults?.length) {
      const { error } = await supabase.from("user_permissions")
        .upsert(defaults.map((d) => ({ user_id: id, ...d })), { onConflict: "user_id,area" });
      failed = error?.message;
    }
  }
  revalidatePath("/users", "layout");
  redirect(failed ? `/users/${id}?error=${encodeURIComponent(failed)}` : `/users/${id}`);
}

export async function setStatus(id: string, status: "active" | "paused" | "removed"): Promise<void> {
  await requireArea("users", true);
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ status }).eq("id", id).select("id");
  revalidatePath("/users", "layout");
  if (error || !data?.length) {
    redirect(`/users/${id}?error=${encodeURIComponent(error?.message ?? "You cannot change this user.")}`);
  }
  redirect(status === "removed" ? "/users" : `/users/${id}`);
}
