import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Panel, Stat, Stats } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { invoiceState, usd, type Invoice } from "@/lib/invoices";
import { addDays, periodFor } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";
import { dayLabel, rangeLabel } from "@/lib/time";
import { buildAll, buildDraft, sendAll } from "./actions";

export const metadata: Metadata = { title: "Billing" };

export default async function BillingPage({ searchParams }: PageProps<"/billing">) {
  const viewer = await requireArea("billing");
  const params = await searchParams;
  const basics = await getBasics();
  const current = periodFor(basics.today, basics.rule);
  const asked = typeof params.period === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.period) ? params.period : basics.today;
  const period = periodFor(asked > current.end ? basics.today : asked, basics.rule);
  const isCurrent = period.start === current.start;
  const ended = period.end < basics.today;
  const canEdit = viewer.can("billing", true);
  const supabase = await createClient();

  const [{ data: clients }, { data: details }, { data: moneyRows }, { data: mine }, { data: open }] = await Promise.all([
    supabase.from("clients").select("id, name, is_active").order("name"),
    supabase.from("client_details").select("client_id, bill_rate_usd, contact_email"),
    supabase.rpc("client_money", { p_from: period.start, p_to: period.end }),
    supabase.from("invoices").select("*").eq("period_start", period.start).neq("status", "void"),
    supabase.from("invoices").select("*").eq("status", "sent").neq("period_start", period.start).order("due_on"),
  ]);
  const detail = new Map((details ?? []).map((d) => [d.client_id, d]));
  const live = new Map(((moneyRows ?? []) as { client_id: string; seconds: number; bill_usd: number | null }[]).map((m) => [m.client_id, m]));
  const invoiceOf = new Map(((mine ?? []) as Invoice[]).map((i) => [i.client_id, i]));
  const nameOf = new Map((clients ?? []).map((c) => [c.id, c.name]));

  const rows = (clients ?? []).flatMap((c) => {
    const inv = invoiceOf.get(c.id);
    const m = live.get(c.id);
    if (!inv && !Number(m?.seconds ?? 0)) return [];
    const rate = detail.get(c.id)?.bill_rate_usd;
    const hours = Number(m?.seconds ?? 0) / 3600;
    const amount = inv ? Number(inv.total_usd) : m?.bill_usd != null ? Number(m.bill_usd) : null;
    return [{ client: c, inv, hours, rate: rate == null ? null : Number(rate), amount }];
  });
  const total = rows.reduce((t, r) => t + (r.amount ?? 0), 0);
  const sent = rows.filter((r) => r.inv && r.inv.status !== "draft");
  const paid = rows.filter((r) => r.inv?.status === "paid");
  const toBuild = rows.filter((r) => !r.inv && r.rate !== null).map((r) => r.client.id);
  const drafts = rows.filter((r) => r.inv?.status === "draft").length;

  return (
    <>
      <PageHeader title="Billing" subtitle={`${isCurrent ? "This period" : "Period"}, ${rangeLabel(period.start, period.end)}`}>
        <Link href={`/billing?period=${addDays(period.start, -1)}`} className="btn btn-secondary">Earlier</Link>
        {!isCurrent ? <Link href={`/billing?period=${addDays(period.end, 1)}`} className="btn btn-secondary">Later</Link> : null}
        {!isCurrent ? <Link href="/billing" className="btn btn-secondary">This period</Link> : null}
      </PageHeader>
      <Flash params={params} />

      <Stats>
        <Stat label={ended ? "To bill" : "To bill so far"} value={usd(total)} sub={ended ? `Ended ${dayLabel(period.end)}` : `Ends ${dayLabel(period.end)}`} />
        <Stat label="Sent" value={usd(sent.reduce((t, r) => t + (r.amount ?? 0), 0))} sub={`${sent.length} of ${rows.length} invoices`} />
        <Stat label="Paid" value={usd(paid.reduce((t, r) => t + (r.amount ?? 0), 0))} sub={`${paid.length} of ${rows.length} invoices`} />
      </Stats>

      <Panel
        title="Invoices"
        action={canEdit && ended && (toBuild.length || drafts) ? (
          <div className="flex flex-wrap gap-2">
            {toBuild.length ? <form action={buildAll.bind(null, period.start, toBuild)}><SubmitButton className="btn btn-secondary" pending="Creating…">Create all drafts</SubmitButton></form> : null}
            {drafts ? <form action={sendAll.bind(null, period.start)}><SubmitButton pending="Sending…">Send all drafts</SubmitButton></form> : null}
          </div>
        ) : null}
      >
        {rows.map(({ client, inv, hours, rate, amount }) => {
          const state = inv ? invoiceState(inv, basics.today) : { label: ended ? "Not invoiced" : "Building", tone: "status" };
          return (
            <div key={client.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
              <div className="min-w-0 flex-[3_1_220px]">
                <div className="text-[15px] font-semibold break-words">{client.name}{inv ? `, ${inv.number}` : ""}</div>
                <div className="mt-0.5 text-sm text-ink-2">
                  {rate === null ? `${hours.toFixed(1)} h. No bill rate set for this client` : `${hours.toFixed(1)} h x $${rate}`}
                </div>
              </div>
              <div className="flex-none text-lg font-semibold whitespace-nowrap">{amount === null ? "–" : usd(amount)}</div>
              <span className={`${state.tone} flex-none`}>{state.label}</span>
              {inv ? <Link href={`/billing/${inv.id}`} className="btn btn-secondary btn-sm">{inv.status === "draft" ? "Preview" : "Open"}</Link> : null}
              {!inv && canEdit && ended && rate !== null ? (
                <form action={buildDraft.bind(null, client.id, period.start)}><SubmitButton className="btn btn-secondary btn-sm" pending="…">Create draft</SubmitButton></form>
              ) : null}
              {!inv && rate === null && viewer.can("clients", true) ? <Link href={`/clients/${client.id}/edit`} className="btn btn-secondary btn-sm">Set rate</Link> : null}
            </div>
          );
        })}
        {!rows.length ? <Empty>No hours were clocked for a client in this period.</Empty> : null}
        <p className="hint mx-1 my-0">
          Invoices build themselves from the same clocked hours that run payroll.
          {ended ? " Create the drafts, check them, then send." : " They can be created and sent once the period has ended."}
        </p>
      </Panel>

      {(open ?? []).length ? (
        <Panel title="Waiting to be paid, other periods">
          {((open ?? []) as Invoice[]).map((inv) => {
            const state = invoiceState(inv, basics.today);
            return (
              <div key={inv.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                <div className="min-w-0 flex-[3_1_220px]">
                  <div className="text-[15px] font-semibold break-words">{nameOf.get(inv.client_id) ?? "Client"}, {inv.number}</div>
                  <div className="mt-0.5 text-sm text-ink-2">{rangeLabel(inv.period_start, inv.period_end)}</div>
                </div>
                <div className="flex-none text-lg font-semibold whitespace-nowrap">{usd(Number(inv.total_usd))}</div>
                <span className={`${state.tone} flex-none`}>{state.label}</span>
                <Link href={`/billing/${inv.id}`} className="btn btn-secondary btn-sm">Open</Link>
              </div>
            );
          })}
        </Panel>
      ) : null}
    </>
  );
}
