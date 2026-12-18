import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Reveal, TONE } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { weekShare } from "@/lib/client-page";
import { health, metricValues } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays, isoWeekday, periodFor } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { hoursText, money, rangeLabel } from "@/lib/time";
import { addClient } from "./actions";

export const metadata: Metadata = { title: "Clients" };

export type Money = { client_id: string; seconds: number; bill_usd: number | null; cost_egp: number | null; cost_usd: number | null };

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const viewer = await requireArea("clients");
  const params = await searchParams;
  const basics = await getBasics();
  const period = periodFor(basics.today, basics.rule);
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const supabase = await createClient();
  const [{ data: clients }, { data: details }, { data: moneyRows }, metrics, sums] = await Promise.all([
    supabase.from("clients").select("id, name, is_active").order("name"),
    supabase.from("client_details").select("client_id, service, next_move, bill_rate_usd"),
    supabase.rpc("client_money", { p_from: period.start, p_to: period.end }),
    loadMetrics(), loadSums(weekStart, basics.today, { byDay: false, byAgent: false }),
  ]);
  const detail = new Map((details ?? []).map((d) => [d.client_id, d]));
  const cash = new Map(((moneyRows ?? []) as Money[]).map((m) => [m.client_id, m]));
  const values = metricValues(metrics, sums);
  const share = weekShare(basics.today, basics.rule.workdays);
  const canEdit = viewer.can("clients", true);
  const showAll = params.all === "1";
  const list = (clients ?? []).filter((c) => showAll || c.is_active);
  const hidden = (clients ?? []).length - (clients ?? []).filter((c) => c.is_active).length;

  return (
    <>
      <PageHeader title="Clients" subtitle={`${(clients ?? []).filter((c) => c.is_active).length} active, pay period ${rangeLabel(period.start, period.end)}`}>
        {hidden ? <Link href={showAll ? "/clients" : "/clients?all=1"} className="btn btn-secondary">{showAll ? "Active only" : "Show ended"}</Link> : null}
      </PageHeader>
      <Flash params={params} />

      {list.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-[18px]">
          {list.map((c) => {
            const d = detail.get(c.id);
            const m = cash.get(c.id);
            const h = health(metrics.filter((x) => x.client_id === c.id), values, share);
            const profit = m?.bill_usd != null && m.cost_usd != null ? Number(m.bill_usd) - Number(m.cost_usd) : null;
            return (
              <Link key={c.id} href={`/clients/${c.id}`} className="glass flex flex-col gap-4 p-[22px] text-ink no-underline transition-transform hover:-translate-y-0.5 hover:text-ink">
                <span className="flex items-start gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-semibold tracking-[-0.01em] break-words">{c.name}</span>
                    <span className="block text-sm text-ink-2 break-words">{d?.service ?? (c.is_active ? "No service set yet" : "Ended")}</span>
                  </span>
                  <span className={`${TONE[h.tone]} flex-none !text-[13px] font-medium`}>{c.is_active ? h.label : "Ended"}</span>
                </span>
                <span className="tile flex w-full justify-between gap-3 px-4 py-3 text-[13px] text-ink-2">
                  <span>Hours<br /><span className="text-lg font-semibold text-ink">{hoursText(Number(m?.seconds ?? 0))}</span></span>
                  <span>To bill<br /><span className="text-lg font-semibold text-ink">{m?.bill_usd != null ? `$${money(Number(m.bill_usd))}` : d?.bill_rate_usd == null ? "No rate" : "$0"}</span></span>
                  {profit !== null ? <span>Profit<br /><span className="text-lg font-semibold text-ink">${money(profit)}</span></span> : null}
                </span>
                {d?.next_move ? <span className="text-sm leading-[1.45] text-ink-2 break-words">Next: {d.next_move}</span> : null}
              </Link>
            );
          })}
        </div>
      ) : (
        <Panel><Empty>No clients yet.{canEdit ? " Add your first client, then assign agents to it from each agent's profile." : ""}</Empty></Panel>
      )}

      {canEdit ? (
        <Reveal label="Add client" primary>
          <form action={addClient} className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[1_1_240px]">
              <label htmlFor="client-name" className="label">Client name</label>
              <input id="client-name" name="name" required maxLength={120} className="field" />
            </div>
            <SubmitButton pending="Adding…">Add client</SubmitButton>
          </form>
        </Reveal>
      ) : null}
    </>
  );
}
