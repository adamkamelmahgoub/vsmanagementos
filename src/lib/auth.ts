import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeFor, STAFF_ROLES, type Area, type Permission, type Role, type Status } from "@/lib/permissions";

export type Viewer = {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: Status;
  permissions: Permission[];
  can: (area: Area, edit?: boolean) => boolean;
};

/** The signed-in user with their role and switches, or null. Read once per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const [{ data: profile }, { data: perms }] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, role, status").eq("id", auth.user.id).maybeSingle(),
    supabase.from("user_permissions").select("area, can_view, can_edit").eq("user_id", auth.user.id),
  ]);
  if (!profile) return null;

  const permissions = (perms ?? []) as Permission[];
  const role = profile.role as Role;
  return {
    id: profile.id,
    email: profile.email,
    name: profile.full_name,
    role,
    status: profile.status as Status,
    permissions,
    can: (area, edit = false) =>
      role === "owner" || permissions.some((p) => p.area === area && (edit ? p.can_edit : p.can_view)),
  };
});

/** Any active signed-in user. Paused and removed logins are signed out. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/auth/signout?reason=none");
  if (viewer.status !== "active") redirect(`/auth/signout?reason=${viewer.status}`);
  return viewer;
}

/** Management app users only. Everyone else goes to their own app. */
export async function requireStaff(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!STAFF_ROLES.includes(viewer.role)) redirect(homeFor(viewer.role));
  return viewer;
}

/** A management screen behind a view (or edit) switch. */
export async function requireArea(area: Area, edit = false): Promise<Viewer> {
  const viewer = await requireStaff();
  if (!viewer.can(area, edit)) redirect("/today");
  return viewer;
}

export async function requireOwner(): Promise<Viewer> {
  const viewer = await requireStaff();
  if (viewer.role !== "owner") redirect("/today");
  return viewer;
}
