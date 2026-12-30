import { AREA_LABEL, ROLE_LABEL, type Area, type Role } from "@/lib/permissions";

export type AuditEntry = {
  id: number;
  at: string;
  actor_id: string | null;
  actor_email: string | null;
  action: "insert" | "update" | "delete";
  table_name: string;
  row_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

const SETTING_LABEL: Record<string, string> = {
  company_name: "company name",
  timezone: "time zone",
  pay_period_anchor: "first pay period start",
  pay_period_days: "pay period length",
  workdays: "workdays",
  default_daily_limit_hours: "default daily limit",
  egp_per_usd: "exchange rate",
  email_from_name: "email sender name",
  email_from_address: "email sender address",
};

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "empty" : Array.isArray(v) ? v.join(", ") : String(v));

/**
 * One plain sentence per audit entry, or null for entries that are only
 * bookkeeping (for example the switches created automatically with a new user).
 */
export function describeAudit(e: AuditEntry, names: Map<string, string>): string | null {
  const actor = e.actor_id ? names.get(e.actor_id) ?? e.actor_email ?? "Someone" : "The system";
  const b = e.before ?? {};
  const a = e.after ?? {};

  if (e.table_name === "profiles") {
    const who = String(a.full_name ?? b.full_name ?? "a user");
    if (e.action === "insert") return `${actor} gave ${who} a login as ${ROLE_LABEL[a.role as Role]}`;
    if (e.action === "delete") return `${actor} deleted ${who}`;
    const parts: string[] = [];
    if (a.full_name !== b.full_name) parts.push(`renamed ${show(b.full_name)} to ${show(a.full_name)}`);
    if (a.role !== b.role) parts.push(`changed ${who} from ${ROLE_LABEL[b.role as Role]} to ${ROLE_LABEL[a.role as Role]}`);
    if (a.status !== b.status) {
      parts.push(a.status === "paused" ? `paused ${who}'s login`
        : a.status === "removed" ? `removed ${who}`
        : `turned ${who}'s login back on`);
    }
    if (parts.length) return `${actor} ${parts.join(" and ")}`;
    if (!b.first_login_at && a.first_login_at) return `${who} logged in for the first time`;
    if (a.last_login_at !== b.last_login_at) return `${who} logged in`;
    return null;
  }

  if (e.table_name === "user_permissions") {
    if (e.action !== "update") return null;
    const who = names.get(String(a.user_id)) ?? "a user";
    const area = AREA_LABEL[a.area as Area];
    const parts: string[] = [];
    if (a.can_view !== b.can_view) parts.push(`view ${a.can_view ? "on" : "off"}`);
    if (a.can_edit !== b.can_edit) parts.push(`edit ${a.can_edit ? "on" : "off"}`);
    return parts.length ? `${actor} turned ${area} ${parts.join(" and ")} for ${who}` : null;
  }

  if (e.table_name === "settings" && e.action === "update") {
    const parts = Object.keys(SETTING_LABEL)
      .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
      .map((k) => `${SETTING_LABEL[k]} from ${show(b[k])} to ${show(a[k])}`);
    return parts.length ? `${actor} changed ${parts.join(", ")}` : null;
  }

  if (e.table_name === "shift_changes") {
    const row = e.action === "delete" ? b : a;
    const who = names.get(String(row.agent_id)) ?? "an agent";
    if (e.action === "delete") return `${actor} put ${who} back on the usual shift for ${row.business_date}`;
    if (row.is_off) return `${actor} took away ${who}'s shift on ${row.business_date}`;
    return `${actor} set ${who}'s shift on ${row.business_date} to ${String(row.starts).slice(0, 5)} to ${String(row.ends).slice(0, 5)}`;
  }

  if (e.table_name === "role_default_permissions") return null;
  return `${actor} ${e.action === "insert" ? "added to" : e.action === "delete" ? "deleted from" : "changed"} ${e.table_name}`;
}

export function formatWhen(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}
