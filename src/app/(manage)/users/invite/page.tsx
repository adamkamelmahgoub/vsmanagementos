import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Invite user" };

const HINT: Record<Role, string> = {
  owner: "Everything, including users and settings.",
  manager: "Agents, Hours, Activity, Hiring and Clients to start with.",
  finance: "Payroll and Billing to start with.",
  team_lead: "Hours and activity of their own agents. Never pay.",
  agent: "Clocks in and sees their own hours, results and pay.",
  client_viewer: "Sees their own client's results and reports only.",
};

export default async function InvitePage({ searchParams }: PageProps<"/users/invite">) {
  const viewer = await requireStaff();
  const { role, client } = await searchParams;
  const viaUsers = viewer.can("users", true);
  const viaAgents = viewer.can("agents", true) && viewer.role !== "team_lead";
  if (!viaUsers && !viaAgents) redirect("/today");
  const fromAgents = role === "agent";
  const supabase = await createClient();
  const { data: clients } = viaUsers ? await supabase.from("clients").select("id, name").eq("is_active", true).order("name") : { data: [] };

  // Without Users access, only agents can be added.
  const roles = ROLES
    .filter((r) => (viaUsers ? r !== "owner" || viewer.role === "owner" : r === "agent"))
    .map((r) => ({ value: r, label: ROLE_LABEL[r], hint: HINT[r] }));
  return (
    <>
      <PageHeader title={fromAgents || !viaUsers ? "Add agent" : "Invite user"} subtitle={fromAgents || !viaUsers ? "Agents" : "Users"} />
      <InviteForm
        roles={roles} initial={role === "client_viewer" && viaUsers ? "client_viewer" : "agent"} from={fromAgents || !viaUsers ? "agents" : "users"}
        clients={clients ?? []} client={typeof client === "string" ? client : ""}
      />
    </>
  );
}
