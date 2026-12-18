import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { accessSummary, ROLE_LABEL, ROLES, type Permission, type Role, type Status } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Users" };

type Row = {
  id: string; full_name: string; email: string; role: Role; status: Status; first_login_at: string | null;
  user_permissions: Permission[];
};

function StatusNote({ user }: { user: Row }) {
  if (user.status === "paused") return <span className="status status-warn">Login paused</span>;
  if (user.status === "removed") return <span className="status">Removed</span>;
  if (!user.first_login_at) return <span className="status">Invited, not logged in yet</span>;
  return null;
}

function UserRow({ user, canEdit }: { user: Row; canEdit: boolean }) {
  return (
    <div className="row">
      <div className="min-w-0 flex-[2_1_200px]">
        <div className="text-base font-semibold break-words">{user.full_name}</div>
        <div className="mt-0.5 text-sm text-ink-2">{accessSummary(user.role, user.user_permissions)}</div>
        <div className="mt-1 empty:hidden"><StatusNote user={user} /></div>
      </div>
      <span className="flex-[1_1_120px]"><span className="chip">{ROLE_LABEL[user.role]}</span></span>
      <Link href={`/users/${user.id}`} className="btn btn-secondary btn-sm">{canEdit ? "Edit" : "View"}</Link>
    </div>
  );
}

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const viewer = await requireArea("users");
  const canEdit = viewer.can("users", true);
  const { show } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, status, first_login_at, user_permissions(area, can_view, can_edit)")
    .order("full_name");
  const all = (data ?? []) as Row[];

  const live = all.filter((u) => u.status !== "removed");
  const removed = all.filter((u) => u.status === "removed");
  const agents = live.filter((u) => u.role === "agent");
  const showAgents = show === "agents";
  const others = live
    .filter((u) => u.role !== "agent")
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.full_name.localeCompare(b.full_name));

  return (
    <>
      <PageHeader title="Users" subtitle="Who can log in and what they see" />
      <div className="glass px-6 pt-5 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[15px] text-ink-3">Give anyone a login and choose exactly what they can see and change.</div>
          {canEdit ? <Link href="/users/invite" className="btn btn-primary">Invite user</Link> : null}
        </div>
        {error ? <div className="notice notice-bad mt-4" role="alert">{error.message}</div> : null}

        {showAgents ? (
          <>
            <div className="row">
              <Link href="/users" className="btn btn-secondary btn-sm">Back to all users</Link>
              <div className="text-base font-semibold">{agents.length} {agents.length === 1 ? "agent" : "agents"}</div>
            </div>
            {agents.map((u) => <UserRow key={u.id} user={u} canEdit={canEdit} />)}
          </>
        ) : (
          <>
            {others.map((u) => <UserRow key={u.id} user={u} canEdit={canEdit} />)}
            {agents.length ? (
              <div className="row">
                <div className="min-w-0 flex-[2_1_200px]">
                  <div className="text-base font-semibold">{agents.length} {agents.length === 1 ? "agent" : "agents"}</div>
                  <div className="mt-0.5 text-sm text-ink-2">Their own hours, results and pay</div>
                </div>
                <span className="flex-[1_1_120px]"><span className="chip">Agent</span></span>
                <Link href="/users?show=agents" className="btn btn-secondary btn-sm">{canEdit ? "Edit" : "View"}</Link>
              </div>
            ) : null}
          </>
        )}
      </div>

      {removed.length && !showAgents ? (
        <details className="glass px-6 py-4">
          <summary className="cursor-pointer text-[15px] font-semibold">Removed users ({removed.length})</summary>
          <div className="mt-1">{removed.map((u) => <UserRow key={u.id} user={u} canEdit={canEdit} />)}</div>
        </details>
      ) : null}
    </>
  );
}
