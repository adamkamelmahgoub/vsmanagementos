import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { loadSession } from "@/lib/session";
import { homeFor, STAFF_ROLES, type Area, type Permission, type Role, type Status } from "@/lib/permissions";

export type Viewer = {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: Status;
  /** For a client viewer: the client they belong to. */
  clientId: string | null;
  permissions: Permission[];
  can: (area: Area, edit?: boolean) => boolean;
};

/** The signed-in user with their role and switches, or null. Read once per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await loadSession();
  if (!session?.profile) return null;
  const { profile } = session;
  const permissions = session.permissions as Permission[];
  const role = profile.role as Role;
  return {
    id: profile.id,
    email: profile.email,
    name: profile.full_name,
    role,
    status: profile.status as Status,
    clientId: profile.client_id ?? null,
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
