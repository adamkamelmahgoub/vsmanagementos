import type { Area } from "@/lib/permissions";

/** Management screens that sit behind a view switch, in menu order. */
export const SECTIONS: { area: Area; group: "Team" | "Business" | "Setup"; title: string; subtitle: string; phase: number }[] = [
  { area: "agents", group: "Team", title: "Agents", subtitle: "Everyone on the team", phase: 2 },
  { area: "hours", group: "Team", title: "Hours", subtitle: "This week", phase: 2 },
  { area: "payroll", group: "Team", title: "Payroll", subtitle: "This pay period", phase: 3 },
  { area: "activity", group: "Team", title: "Activity", subtitle: "Today", phase: 4 },
  { area: "hiring", group: "Team", title: "Hiring", subtitle: "Candidates", phase: 7 },
  { area: "clients", group: "Business", title: "Clients", subtitle: "Active clients", phase: 5 },
  { area: "sales", group: "Business", title: "Sales", subtitle: "Pipeline and commission", phase: 7 },
  { area: "billing", group: "Business", title: "Billing", subtitle: "This period", phase: 6 },
  { area: "reports", group: "Business", title: "Reports", subtitle: "Sent for you on a schedule", phase: 5 },
  { area: "metrics", group: "Business", title: "Metrics", subtitle: "Everything you track", phase: 4 },
  { area: "users", group: "Setup", title: "Users", subtitle: "Who can log in and what they see", phase: 1 },
];
