import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash, Panel, Reveal, Stat, Stats } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { dayLabel, money } from "@/lib/time";
import { DealFields } from "./deal-fields";
import { addDeal, logActivity, moveDeal, payCommission, winDeal } from "./actions";

export const metadata: Metadata = { title: "Sales" };

const COLUMNS = [["new_lead", "New lead"], ["audit_booked", "Audit booked"], ["proposal_sent", "Proposal sent"], ["won", "Won"]] as const;

type Deal = { id: string; company: string; contact_name: string | null; monthly_value_usd: number; stage: string; caller_id: string | null; won_on: string | null; client_id: string | null };

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const viewer = await requireArea("sales");
  const params = await searchParams;
  const basics = await getBasics();
  const month = `${basics.today.slice(0, 8)}01`;
  const supabase = await createClient();
  const [{ data: dealRows }, { data: people }, { data: activity }, { data: commissions }, { data: settings }] = await Promise.all([
    supabase.from("deals").select("id, company, contact_name, monthly_value_usd, stage, caller_id, won_on, client_id").order("updated_at", { ascending: false }).limit(400),
    supabase.from("profiles").select("id, full_name, role").neq("status", "removed").in("role", ["owner", "manager", "team_lead", "agent"]).order("full_name"),
    supabase.from("sales_activity").select("caller_id, dials, meetings").gte("business_date", month).lte("business_date", basics.today),
    supabase.from("commissions").select("id, deal_id, caller_id, amount_usd, is_paid, percent"),
    supabase.from("settings").select("commission_percent").maybeSingle(),
  ]);
  const deals = ((dealRows ?? []) as Deal[]).map((d) => ({ ...d, monthly_value_usd: Number(d.monthly_value_usd) }));
  const callers = people ?? [];
  const nameOf = new Map(callers.map((c) => [c.id, c.full_name]));
  const canEdit = viewer.can("sales", true);
  const open = deals.filter((d) => ["new_lead", "audit_booked", "proposal_sent"].includes(d.stage));
  const wonThisMonth = deals.filter((d) => d.stage === "won" && (d.won_on ?? "") >= month);
  const lost = deals.filter((d) => d.stage === "lost");
  const owed = (commissions ?? []).filter((c) => !c.is_paid);
  const percent = Number(settings?.commission_percent ?? 10);

  const callerIds = [...new Set([...(activity ?? []).map((a) => a.caller_id), ...(commissions ?? []).map((c) => c.caller_id), ...deals.flatMap((d) => (d.caller_id ? [d.caller_id] : []))])];
  const callerRows = callerIds.map((id) => ({
    id, name: nameOf.get(id) ?? "Someone",
    dials: (activity ?? []).filter((a) => a.caller_id === id).reduce((t, a) => t + a.dials, 0),
    meetings: (activity ?? []).filter((a) => a.caller_id === id).reduce((t, a) => t + a.meetings, 0),
    won: wonThisMonth.filter((d) => d.caller_id === id).length,
    owed: owed.filter((c) => c.caller_id === id),
  })).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Sales" subtitle="Pipeline and commission" />
      <Flash params={params} />

      <Stats>
        <Stat label="Open pipeline" value={`$${money(open.reduce((t, d) => t + d.monthly_value_usd, 0))}`} unit="per month" sub={`${open.length} deal${open.length === 1 ? "" : "s"}`} />
        <Stat label="Won this month" value={`$${money(wonThisMonth.reduce((t, d) => t + d.monthly_value_usd, 0))}`} unit="per month" sub={`${wonThisMonth.length} deal${wonThisMonth.length === 1 ? "" : "s"}`} />
        <Stat label="Commission owed" value={`$${money(owed.reduce((t, c) => t + Number(c.amount_usd), 0))}`} sub={owed.length ? `${owed.length} to pay` : "Nothing to pay"} />
      </Stats>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] items-start gap-[18px]">
        {COLUMNS.map(([stage, title]) => {
          const list = stage === "won" ? deals.filter((d) => d.stage === "won").slice(0, 8) : deals.filter((d) => d.stage === stage);
          return (
            <section key={stage} className="glass flex min-w-0 flex-col gap-2.5 p-4">
              <h2 className="mx-1 my-0 flex items-baseline justify-between gap-2 text-base font-semibold">
                {title}<span className="text-sm font-medium text-ink-2">{list.length}</span>
              </h2>
              {list.map((d) => (
                <div key={d.id} className="tile flex flex-col gap-2 px-3.5 py-3">
                  <div>
                    <Link href={`/sales/${d.id}`} className="text-[15px] font-semibold break-words no-underline">{d.company}</Link>
                    <div className="text-sm text-ink-2 break-words">
                      ${money(d.monthly_value_usd)} per month{d.caller_id ? `, ${nameOf.get(d.caller_id) ?? "caller"}` : ""}
                      {d.stage === "won" && d.won_on ? `. Won ${dayLabel(d.won_on)}` : ""}
                    </div>
                  </div>
                  {canEdit && d.stage !== "won" ? (
                    <div className="flex flex-wrap gap-1.5">
                      {stage !== "new_lead" ? <form action={moveDeal.bind(null, d.id, "back")}><button className="btn btn-secondary btn-sm !min-h-9 !px-3" aria-label={`Move ${d.company} back a stage`}>Back</button></form> : null}
                      {stage !== "proposal_sent" ? <form action={moveDeal.bind(null, d.id, "forward")}><button className="btn btn-secondary btn-sm !min-h-9 !px-3" aria-label={`Move ${d.company} to the next stage`}>Next</button></form> : null}
                      <form action={winDeal.bind(null, d.id)}><SubmitButton className="btn btn-primary btn-sm !min-h-9 !px-3" pending="…">Won</SubmitButton></form>
                      <form action={moveDeal.bind(null, d.id, "lost")}><button className="btn btn-secondary btn-sm btn-danger !min-h-9 !px-3" aria-label={`Mark ${d.company} as lost`}>Lost</button></form>
                    </div>
                  ) : null}
                  {d.stage === "won" && d.client_id && viewer.can("clients") ? <Link href={`/clients/${d.client_id}`} className="text-sm font-medium">Open client</Link> : null}
                </div>
              ))}
              {!list.length ? <div className="px-1 py-1 text-sm text-ink-2">Nothing here.</div> : null}
            </section>
          );
        })}
      </div>

      {canEdit ? (
        <Reveal label="Add deal" primary>
          <form action={addDeal} className="flex flex-col gap-3">
            <DealFields callers={callers} />
            <div><SubmitButton pending="Adding…">Add deal</SubmitButton></div>
          </form>
        </Reveal>
      ) : null}

      {lost.length ? (
        <Panel title={`Lost, ${lost.length}`}>
          {lost.slice(0, 10).map((d) => (
            <div key={d.id} className="tile flex flex-wrap items-center gap-3 px-4 py-3">
              <Link href={`/sales/${d.id}`} className="min-w-0 flex-1 text-[15px] font-semibold break-words no-underline">{d.company}</Link>
              {canEdit ? <form action={moveDeal.bind(null, d.id, "reopen")}><button className="btn btn-secondary btn-sm">Reopen</button></form> : null}
            </div>
          ))}
        </Panel>
      ) : null}

      <Panel title="Callers and commission">
        <p className="hint mx-1 mt-0 mb-1">{percent}% of a new client&apos;s first month, calculated when a deal is won. Dials and meetings are for this month.</p>
        {callerRows.length ? (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[520px] border-separate border-spacing-0">
              <thead>
                <tr className="text-left text-[13px] text-ink-2">
                  <th scope="col" className="border-b border-line px-3 py-3 font-medium">Caller</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Dials</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Meetings</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Deals won</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Commission owed</th>
                </tr>
              </thead>
              <tbody>
                {callerRows.map((r) => (
                  <tr key={r.id} className="text-[15px] [&:last-child>*]:border-b-0">
                    <th scope="row" className="border-b border-line px-3 py-3.5 text-left font-semibold">{r.name}</th>
                    <td className="border-b border-line px-3 py-3.5 text-right tabular-nums">{r.dials}</td>
                    <td className="border-b border-line px-3 py-3.5 text-right tabular-nums">{r.meetings}</td>
                    <td className="border-b border-line px-3 py-3.5 text-right tabular-nums">{r.won}</td>
                    <td className="border-b border-line px-3 py-2.5 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="font-semibold tabular-nums">${money(r.owed.reduce((t, c) => t + Number(c.amount_usd), 0))}</span>
                        {canEdit ? r.owed.map((c) => (
                          <form key={c.id} action={payCommission.bind(null, c.id)}>
                            <button className="btn btn-secondary btn-sm !min-h-9" aria-label={`Mark $${money(Number(c.amount_usd))} commission for ${r.name} as paid`}>Mark ${money(Number(c.amount_usd))} paid</button>
                          </form>
                        )) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="tile px-4 py-3.5 text-[15px] text-ink-3">No callers yet. Pick a caller on a deal, or log their dials below.</div>}

        {canEdit ? (
          <Reveal label="Log dials and meetings">
            <form action={logActivity} className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-[2_1_180px]">
                <label htmlFor="act-caller" className="label">Caller</label>
                <select id="act-caller" name="caller_id" required defaultValue="" className="field">
                  <option value="" disabled>Choose</option>
                  {callers.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                </select>
              </div>
              <div className="min-w-0 flex-[1_1_150px]">
                <label htmlFor="act-date" className="label">Day</label>
                <input id="act-date" name="date" type="date" defaultValue={basics.today} max={basics.today} className="field" />
              </div>
              <div className="min-w-0 flex-[1_1_100px]">
                <label htmlFor="act-dials" className="label">Dials</label>
                <input id="act-dials" name="dials" type="number" inputMode="numeric" min={0} step={1} required className="field" />
              </div>
              <div className="min-w-0 flex-[1_1_100px]">
                <label htmlFor="act-meetings" className="label">Meetings</label>
                <input id="act-meetings" name="meetings" type="number" inputMode="numeric" min={0} step={1} required className="field" />
              </div>
              <SubmitButton>Save</SubmitButton>
            </form>
            <div className="hint mt-2">This sets the day&apos;s totals for that caller. Saving again replaces them.</div>
          </Reveal>
        ) : null}
      </Panel>
    </>
  );
}
