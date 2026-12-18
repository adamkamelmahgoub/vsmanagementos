import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { describeAudit, formatWhen, type AuditEntry } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import {
  accessSummary, AREA_LABEL, AREAS, FIXED_ROLES, ROLE_LABEL, ROLES, switchAllowed,
  type Permission, type Role, type Status,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { resendInvite, resetPermissions, setStatus } from "../actions";
import { DetailsForm, PermissionsForm } from "./user-forms";

export const metadata: Metadata = { title: "User" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function UserPage({ params, searchParams }: PageProps<"/users/[id]">) {
  const viewer = await requireArea("users");
  const { id } = await params;
  const { invited, error: errorParam } = await searchParams;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const [{ data: user }, { data: perms }, basics, { data: clients }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
    supabase.from("user_permissions").select("area, can_view, can_edit").eq("user_id", id),
    getBasics(),
    supabase.from("clients").select("id, name").order("name"),
  ]);
  if (!user) notFound();

  const role = user.role as Role;
  const status = user.status as Status;
  const permissions = (perms ?? []) as Permission[];
  const timeZone = basics.timeZone;
  const isOwner = viewer.role === "owner";
  const isSelf = viewer.id === user.id;
  // Mirrors the database rules, so buttons that would be refused are not shown.
  const canEdit = viewer.can("users", true) && status !== "removed" && (isOwner || (role !== "owner" && !isSelf));

  // History is readable by the owner only (row level security returns nothing otherwise).
  const { data: audit } = await supabase
    .from("audit_log").select("*")
    .or(`and(table_name.eq.profiles,row_id.eq.${id}),and(table_name.eq.user_permissions,row_id.like."${id}:*")`)
    .order("id", { ascending: false }).limit(60);
  const entries = (audit ?? []) as AuditEntry[];
  const actorIds = [...new Set(entries.map((e) => e.actor_id).filter((x): x is string => !!x))];
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", actorIds)
    : { data: [] };
  const names = new Map<string, string>((actors ?? []).map((a) => [a.id, a.full_name]));
  names.set(user.id, user.full_name);
  const history = entries
    .map((e) => ({ id: e.id, at: e.at, text: describeAudit(e, names) }))
    .filter((e) => e.text);

  const rows = AREAS.map((area) => {
    const p = permissions.find((x) => x.area === area);
    const allowed = switchAllowed(role, area);
    return {
      area, label: AREA_LABEL[area], view: !!p?.can_view, edit: !!p?.can_edit, allowed,
      note: !allowed && role === "team_lead" ? "Team leads never see pay." : undefined,
    };
  });

  const statusLine =
    status === "paused" ? <span className="status status-warn">Login paused</span>
    : status === "removed" ? <span className="status">Removed</span>
    : user.first_login_at ? <span className="status status-ok">Login on</span>
    : <span className="status">Invited, not logged in yet</span>;

  return (
    <>
      <PageHeader title={user.full_name} subtitle="Users">
        <span className="chip">{ROLE_LABEL[role]}</span>
        <Link href={role === "agent" ? "/users?show=agents" : "/users"} className="btn btn-secondary">Back</Link>
      </PageHeader>

      {invited === "sent" ? <div className="notice notice-ok" role="status">Invite email sent to {user.email}.</div> : null}
      {invited === "failed" ? (
        <div className="notice notice-bad" role="alert">
          The login exists, but the invite email could not be sent. They can still log in at the login page with {user.email}.
        </div>
      ) : null}
      {typeof errorParam === "string" ? <div className="notice notice-bad" role="alert">{errorParam}</div> : null}

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-[18px]">
          <DetailsForm
            key={`${user.full_name}:${role}:${user.client_id ?? ""}`}
            clients={clients ?? []} clientId={user.client_id ?? null}
            id={user.id} name={user.full_name} email={user.email} role={role}
            roles={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
            canEdit={canEdit} canChangeRole={canEdit && isOwner}
          />

          <div className="glass flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Access</h2>
              {isOwner && status !== "removed" && role !== "owner" && !FIXED_ROLES.includes(role) ? (
                <form action={resetPermissions.bind(null, user.id)}>
                  <SubmitButton className="btn btn-secondary btn-sm" pending="Resetting…">Reset to {ROLE_LABEL[role]} defaults</SubmitButton>
                </form>
              ) : null}
            </div>
            {role === "owner" ? (
              <div className="tile px-4 py-3.5 text-[15px] text-ink-3">The owner sees and changes everything. There are no switches.</div>
            ) : FIXED_ROLES.includes(role) ? (
              <div className="tile px-4 py-3.5 text-[15px] text-ink-3">{accessSummary(role, permissions)}. This cannot be widened.</div>
            ) : (
              <>
                {!isOwner ? <div className="hint">Only the owner can change these switches.</div> : null}
                {role === "team_lead" ? <div className="hint">Team leads only ever see the agents assigned to them.</div> : null}
                <PermissionsForm
                  key={JSON.stringify(rows.map((r) => [r.view, r.edit]))}
                  id={user.id} rows={rows} canEdit={isOwner && status !== "removed"}
                />
              </>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-[18px]">
          <div className="glass flex flex-col gap-4 p-6">
            <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Login</h2>
            <div>{statusLine}</div>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-2">Invited</dt><dd className="m-0">{formatWhen(user.invited_at, timeZone)}</dd>
              <dt className="text-ink-2">Last login</dt>
              <dd className="m-0">{user.last_login_at ? formatWhen(user.last_login_at, timeZone) : "Never"}</dd>
            </dl>
            {isSelf ? <div className="hint">This is you.</div> : null}
            {canEdit && !isSelf ? (
              <div className="flex flex-col gap-2.5">
                {status === "active" && !user.first_login_at ? (
                  <form action={resendInvite.bind(null, user.id)}>
                    <SubmitButton className="btn btn-secondary w-full" pending="Sending…">Send invite again</SubmitButton>
                  </form>
                ) : null}
                {status === "active" ? (
                  <form action={setStatus.bind(null, user.id, "paused")}>
                    <SubmitButton className="btn btn-secondary w-full" pending="Pausing…">Pause login</SubmitButton>
                  </form>
                ) : (
                  <form action={setStatus.bind(null, user.id, "active")}>
                    <SubmitButton className="btn btn-primary w-full" pending="Turning on…">Turn login back on</SubmitButton>
                  </form>
                )}
                <details>
                  <summary className="btn btn-secondary btn-danger w-full cursor-pointer list-none">Remove user</summary>
                  <div className="tile mt-2.5 flex flex-col gap-3 p-4">
                    <div className="text-sm leading-[1.45] text-ink-3">
                      {user.full_name} will no longer be able to log in. Their history is kept, and inviting the same email again brings them back.
                    </div>
                    <form action={setStatus.bind(null, user.id, "removed")}>
                      <SubmitButton className="btn btn-secondary btn-danger w-full" pending="Removing…">Yes, remove {user.full_name}</SubmitButton>
                    </form>
                  </div>
                </details>
              </div>
            ) : null}
            {status === "removed" && viewer.can("users", true) && (isOwner || role !== "owner") ? (
              <form action={setStatus.bind(null, user.id, "active")}>
                <SubmitButton className="btn btn-primary w-full" pending="Restoring…">Bring back and turn login on</SubmitButton>
              </form>
            ) : null}
          </div>

          {isOwner ? (
            <div className="glass flex flex-col gap-3 p-6">
              <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">History</h2>
              {history.length ? (
                <ol className="m-0 flex list-none flex-col p-0">
                  {history.map((h) => (
                    <li key={h.id} className="border-b border-line py-2.5 last:border-b-0">
                      <div className="text-[15px] leading-[1.4]">{h.text}</div>
                      <div className="text-[13px] text-ink-2">{formatWhen(h.at, timeZone)}</div>
                    </li>
                  ))}
                </ol>
              ) : <div className="hint">Nothing yet.</div>}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
