import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { InviteNotice } from "@/components/invite-notice";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getBasics, loadAgents } from "@/lib/team";
import { AgentForm, PayForm } from "./edit-forms";

export const metadata: Metadata = { title: "Edit agent" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditAgentPage({ params, searchParams }: PageProps<"/agents/[id]/edit">) {
  const viewer = await requireArea("agents");
  const { id } = await params;
  const { invited } = await searchParams;
  if (!UUID.test(id)) notFound();
  const canEdit = viewer.can("agents", true);
  const canPay = viewer.can("payroll", true);
  if (!canEdit && !canPay) redirect(`/agents/${id}`);

  const [basics, [agent], supabase] = await Promise.all([getBasics(), loadAgents({ id }), createClient()]);
  if (!agent) notFound();
  const [{ data: clients }, { data: leads }] = await Promise.all([
    supabase.from("clients").select("id, name").eq("is_active", true).order("name"),
    supabase.from("profiles").select("id, full_name").eq("role", "team_lead").eq("status", "active").order("full_name"),
  ]);

  return (
    <>
      <PageHeader title={agent.name} subtitle="Edit agent">
        <Link href={`/agents/${agent.id}`} className="btn btn-secondary">Back</Link>
      </PageHeader>
      <InviteNotice invited={invited} email={agent.email} added />
      <div className="flex max-w-[760px] flex-col gap-[18px]">
        {canEdit ? (
          <AgentForm
            values={{
              id: agent.id, phone: agent.phone ?? "", limit: agent.ownLimit === null ? "" : String(agent.ownLimit),
              defaultLimit: basics.defaultLimit, shiftStart: agent.shiftStart ?? "", shiftEnd: agent.shiftEnd ?? "",
              shiftDays: agent.shiftDays, teamLeadId: agent.teamLeadId ?? "", clientId: agent.clientId ?? "",
            }}
            clients={clients ?? []}
            leads={(leads ?? []).map((l) => ({ id: l.id, name: l.full_name }))}
          />
        ) : null}
        {canPay ? <PayForm id={agent.id} rate={agent.rate === null ? "" : String(agent.rate)} payout={agent.payoutMethod ?? ""}
          waiting={agent.nextRate !== null && agent.nextRateFrom ? `A change to ${agent.nextRate} EGP is waiting. It starts on ${agent.nextRateFrom}.` : null} /> : null}
        {canEdit ? (
          <div className="hint px-1">
            The agent&apos;s name and email are part of their login. {viewer.can("users") ? <Link href={`/users/${agent.id}`}>Change them in Users.</Link> : "The owner changes them in Users."}
          </div>
        ) : null}
      </div>
    </>
  );
}
