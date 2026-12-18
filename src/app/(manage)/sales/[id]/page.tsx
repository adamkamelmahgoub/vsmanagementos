import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteDeal, saveDeal } from "../actions";
import { DealFields } from "../deal-fields";

export const metadata: Metadata = { title: "Deal" };

const STAGE: Record<string, string> = { new_lead: "New lead", audit_booked: "Audit booked", proposal_sent: "Proposal sent", won: "Won", lost: "Lost" };

export default async function DealPage({ params, searchParams }: PageProps<"/sales/[id]">) {
  const viewer = await requireArea("sales");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: deal }, { data: callers }] = await Promise.all([
    supabase.from("deals").select("*").eq("id", id).maybeSingle(),
    supabase.from("profiles").select("id, full_name").neq("status", "removed").in("role", ["owner", "manager", "team_lead", "agent"]).order("full_name"),
  ]);
  if (!deal) notFound();
  const canEdit = viewer.can("sales", true);
  const won = deal.stage === "won";

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href="/sales" className="text-[15px] font-medium">Back to sales</Link></div>
      <PageHeader title={deal.company} subtitle={STAGE[deal.stage] ?? "Deal"} />
      <Flash params={await searchParams} />
      {won ? <div className="notice">This deal is won. Its value and caller are locked because the commission was worked out from them.</div> : null}

      <form action={saveDeal.bind(null, id)} className="glass flex max-w-[760px] flex-col gap-4 p-6">
        <fieldset disabled={!canEdit} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <DealFields deal={{ ...deal, monthly_value_usd: Number(deal.monthly_value_usd) }} callers={callers ?? []} />
        </fieldset>
        {canEdit ? (
          <div className="flex flex-wrap gap-2.5">
            <SubmitButton>Save deal</SubmitButton>
            <Link href="/sales" className="btn btn-secondary">Cancel</Link>
          </div>
        ) : null}
      </form>
      {canEdit && !won ? (
        <form action={deleteDeal.bind(null, id)}><button className="btn btn-secondary btn-danger">Delete deal</button></form>
      ) : null}
    </>
  );
}
