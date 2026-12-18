import type { Area } from "@/lib/permissions";

/** Management screens that sit behind a view switch, in menu order. */
export const SECTIONS: { area: Area; group: "Team" | "Business" | "Setup"; title: string; subtitle: string }[] = [
  { area: "agents", group: "Team", title: "Agents", subtitle: "Everyone on the team" },
  { area: "hours", group: "Team", title: "Hours", subtitle: "This week" },
  { area: "payroll", group: "Team", title: "Payroll", subtitle: "This pay period" },
  { area: "activity", group: "Team", title: "Activity", subtitle: "Today" },
  { area: "hiring", group: "Team", title: "Hiring", subtitle: "Candidates" },
  { area: "clients", group: "Business", title: "Clients", subtitle: "Active clients" },
  { area: "sales", group: "Business", title: "Sales", subtitle: "Pipeline and commission" },
  { area: "billing", group: "Business", title: "Billing", subtitle: "This period" },
  { area: "reports", group: "Business", title: "Reports", subtitle: "Sent for you on a schedule" },
  { area: "metrics", group: "Business", title: "Metrics", subtitle: "Everything you track" },
  { area: "users", group: "Setup", title: "Users", subtitle: "Who can log in and what they see" },
];
