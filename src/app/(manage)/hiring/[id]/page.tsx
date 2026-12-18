import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dayLabel } from "@/lib/time";
import { hire, saveCandidate } from "../actions";
import { CandidateFields } from "../candidate-fields";

export const metadata: Metadata = { title: "Candidate" };

const STAGE: Record<string, string> = { applied: "Applied", interview: "Interview", trial: "Trial shift", hired: "Hired", rejected: "Not hired" };

export default async function CandidatePage({ params, searchParams }: PageProps<"/hiring/[id]">) {
  const viewer = await requireArea("hiring");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: c } = await supabase.from("candidates").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const canEdit = viewer.can("hiring", true);

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href="/hiring" className="text-[15px] font-medium">Back to hiring</Link></div>
      <PageHeader title={c.full_name} subtitle={`${STAGE[c.stage] ?? "Candidate"} since ${dayLabel(c.stage_date)}`}>
        {canEdit && c.stage !== "hired" ? (
          <form action={hire.bind(null, id)}><SubmitButton pending="Hiring…">Hire</SubmitButton></form>
        ) : null}
        {c.stage === "hired" && c.agent_id && viewer.can("agents") ? <Link href={`/agents/${c.agent_id}`} className="btn btn-secondary">Open agent profile</Link> : null}
      </PageHeader>
      <Flash params={await searchParams} />

      <form action={saveCandidate.bind(null, id)} className="glass flex max-w-[760px] flex-col gap-4 p-6">
        <fieldset disabled={!canEdit} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <CandidateFields candidate={c} />
        </fieldset>
        {canEdit ? (
          <div className="flex flex-wrap gap-2.5">
            <SubmitButton>Save</SubmitButton>
            <Link href="/hiring" className="btn btn-secondary">Cancel</Link>
          </div>
        ) : null}
      </form>
    </>
  );
}
