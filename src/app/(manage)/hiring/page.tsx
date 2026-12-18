import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash, Panel, Reveal } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dayLabel } from "@/lib/time";
import { addCandidate, hire, moveCandidate } from "./actions";
import { CandidateFields } from "./candidate-fields";

export const metadata: Metadata = { title: "Hiring" };

const COLUMNS = [["applied", "Applied"], ["interview", "Interview"], ["trial", "Trial shift"], ["hired", "Hired"]] as const;

export default async function HiringPage({ searchParams }: PageProps<"/hiring">) {
  const viewer = await requireArea("hiring");
  const params = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("candidates")
    .select("id, full_name, email, role, stage, stage_date, agent_id").order("stage_date", { ascending: false }).limit(400);
  const all = data ?? [];
  const canEdit = viewer.can("hiring", true);
  const rejected = all.filter((c) => c.stage === "rejected");
  const inProcess = all.filter((c) => ["applied", "interview", "trial"].includes(c.stage)).length;

  return (
    <>
      <PageHeader title="Hiring" subtitle={`${inProcess} candidate${inProcess === 1 ? "" : "s"} in progress`} />
      <Flash params={params} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] items-start gap-[18px]">
        {COLUMNS.map(([stage, title]) => {
          const list = all.filter((c) => c.stage === stage).slice(0, stage === "hired" ? 8 : 100);
          return (
            <section key={stage} className="glass flex min-w-0 flex-col gap-2.5 p-4">
              <h2 className="mx-1 my-0 flex items-baseline justify-between gap-2 text-base font-semibold">
                {title}<span className="text-sm font-medium text-ink-2">{list.length}</span>
              </h2>
              {list.map((c) => (
                <div key={c.id} className="tile flex flex-col gap-2 px-3.5 py-3">
                  <div>
                    <Link href={`/hiring/${c.id}`} className="text-[15px] font-semibold break-words no-underline">{c.full_name}</Link>
                    <div className="text-sm text-ink-2 break-words">{c.role}, {dayLabel(c.stage_date)}</div>
                  </div>
                  {canEdit && stage !== "hired" ? (
                    <div className="flex flex-wrap gap-1.5">
                      {stage !== "applied" ? <form action={moveCandidate.bind(null, c.id, "back")}><button className="btn btn-secondary btn-sm !min-h-9 !px-3" aria-label={`Move ${c.full_name} back a stage`}>Back</button></form> : null}
                      {stage !== "trial" ? <form action={moveCandidate.bind(null, c.id, "forward")}><button className="btn btn-secondary btn-sm !min-h-9 !px-3" aria-label={`Move ${c.full_name} to the next stage`}>Next</button></form> : null}
                      <form action={hire.bind(null, c.id)}><SubmitButton className="btn btn-primary btn-sm !min-h-9 !px-3" pending="Hiring…">Hire</SubmitButton></form>
                      <form action={moveCandidate.bind(null, c.id, "rejected")}><button className="btn btn-secondary btn-sm btn-danger !min-h-9 !px-3" aria-label={`Mark ${c.full_name} as not hired`}>No</button></form>
                    </div>
                  ) : null}
                  {stage === "hired" && c.agent_id && viewer.can("agents") ? <Link href={`/agents/${c.agent_id}`} className="text-sm font-medium">Open agent profile</Link> : null}
                </div>
              ))}
              {!list.length ? <div className="px-1 py-1 text-sm text-ink-2">Nobody here.</div> : null}
            </section>
          );
        })}
      </div>

      <p className="hint mx-1.5 my-0">Candidates are added by hand. Hiring someone creates their agent profile and login, and emails them how to log in.</p>

      {canEdit ? (
        <Reveal label="Add candidate" primary>
          <form action={addCandidate} className="flex flex-col gap-3">
            <CandidateFields />
            <div><SubmitButton pending="Adding…">Add candidate</SubmitButton></div>
          </form>
        </Reveal>
      ) : null}

      {rejected.length ? (
        <Panel title={`Not hired, ${rejected.length}`}>
          {rejected.slice(0, 10).map((c) => (
            <div key={c.id} className="tile flex flex-wrap items-center gap-3 px-4 py-3">
              <Link href={`/hiring/${c.id}`} className="min-w-0 flex-1 text-[15px] font-semibold break-words no-underline">{c.full_name}</Link>
              {canEdit ? <form action={moveCandidate.bind(null, c.id, "reopen")}><button className="btn btn-secondary btn-sm">Reopen</button></form> : null}
            </div>
          ))}
        </Panel>
      ) : null}
    </>
  );
}
