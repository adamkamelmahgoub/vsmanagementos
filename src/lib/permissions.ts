export const ROLES = ["owner", "manager", "finance", "team_lead", "agent", "client_viewer"] as const;
export type Role = (typeof ROLES)[number];

export const AREAS = [
  "agents", "hours", "payroll", "activity", "hiring",
  "clients", "sales", "billing", "reports", "metrics", "users",
] as const;
export type Area = (typeof AREAS)[number];

export type Status = "active" | "paused" | "removed";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  finance: "Finance",
  team_lead: "Team lead",
  agent: "Agent",
  client_viewer: "Client viewer",
};

export const AREA_LABEL: Record<Area, string> = {
  agents: "Agents",
  hours: "Hours",
  payroll: "Payroll",
  activity: "Activity",
  hiring: "Hiring",
  clients: "Clients",
  sales: "Sales",
  billing: "Billing",
  reports: "Reports",
  metrics: "Metrics",
  users: "Users",
};

/** Roles that use the management app. Agents and client viewers have their own. */
export const STAFF_ROLES: Role[] = ["owner", "manager", "finance", "team_lead"];

/** Roles whose access is fixed to their own data, so they have no switches. */
export const FIXED_ROLES: Role[] = ["agent", "client_viewer"];

export type Permission = { area: Area; can_view: boolean; can_edit: boolean };

/** Whether a switch may be turned on for a role. Mirrors the database rules. */
export function switchAllowed(role: Role, area: Area): boolean {
  if (FIXED_ROLES.includes(role)) return false;
  if (role === "team_lead" && area === "payroll") return false;
  return true;
}

export function homeFor(role: Role): string {
  if (role === "agent") return "/agent";
  if (role === "client_viewer") return "/client";
  return "/today";
}

function list(words: string[]): string {
  return words.join(", ");
}

/** The one-line description under a user's name on the Users screen. */
export function accessSummary(role: Role, permissions: Permission[]): string {
  if (role === "owner") return "Everything";
  if (role === "agent") return "Their own hours, results and pay";
  if (role === "client_viewer") return "Their own client's results and reports only";
  const view = AREAS.filter((a) => permissions.some((p) => p.area === a && p.can_view));
  if (view.length === 0) return "Nothing yet";
  if (view.length === AREAS.length) return "Everything";
  const names = view.map((a) => AREA_LABEL[a]);
  const readOnly = view.filter((a) => !permissions.some((p) => p.area === a && p.can_edit));
  let text = names.length <= 2 ? `${names.join(" and ")} only` : list(names);
  if (role === "team_lead") text = `Their own agents: ${names.join(" and ").toLowerCase()}, no pay`;
  if (readOnly.length === view.length) text += " (view only)";
  return text;
}
