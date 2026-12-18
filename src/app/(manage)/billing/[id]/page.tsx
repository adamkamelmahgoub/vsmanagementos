import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash, Panel, Reveal } from "@/components/ui";
import { formatWhen } from "@/lib/audit";
import { requireArea } from "@/lib/auth";
import { invoiceState, loadInvoice, usd } from "@/lib/invoices";
import { getBasics } from "@/lib/team";
import { addLine, deleteDraft, markPaid, refreshHours, removeLine, saveNotes, sendInvoice, voidInvoice } from "../actions";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params, searchParams }: PageProps<"/billing/[id]">) {
  const viewer = await requireArea("billing");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const basics = await getBasics();
  const found = await loadInvoice(id, basics.today);
  if (!found) notFound();
  const { invoice: inv, lines, doc, clientName, contactEmail } = found;
  const canEdit = viewer.can("billing", true);
  const draft = inv.status === "draft";
  const state = invoiceState(inv, basics.today);

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href={`/billing?period=${inv.period_start}`} className="text-[15px] font-medium">Back to billing</Link></div>
      <PageHeader title={`Invoice ${inv.number}`} subtitle={`${clientName}, ${doc.period}`}>
        <span className={`${state.tone} !text-[15px]`}>{state.label}</span>
        <a href={`/billing/${id}/pdf`} target="_blank" rel="noreferrer" className="btn btn-secondary">Open PDF</a>
      </PageHeader>
      <Flash params={await searchParams} />

      <div className="flex flex-wrap items-start gap-[18px]">
        <Panel className="flex-[3_1_420px]">
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[460px] border-separate border-spacing-0">
              <thead>
                <tr className="text-left text-[13px] text-ink-2">
                  <th scope="col" className="border-b border-line px-3 py-3 font-medium">Description</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Hours</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Rate</th>
                  <th scope="col" className="border-b border-line px-3 py-3 text-right font-medium">Amount</th>
                  {draft && canEdit ? <th scope="col" className="border-b border-line px-3 py-3"><span className="sr-only">Remove</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="text-[15px]">
                    <td className="border-b border-line px-3 py-3.5 break-words">{l.description}</td>
                    <td className="border-b border-line px-3 py-3.5 text-right tabular-nums">{l.hours === null ? "" : l.hours.toFixed(2)}</td>
                    <td className="border-b border-line px-3 py-3.5 text-right tabular-nums">{l.rate_usd === null ? "" : usd(l.rate_usd)}</td>
                    <td className="border-b border-line px-3 py-3.5 text-right font-semibold tabular-nums">{usd(l.amount_usd)}</td>
                    {draft && canEdit ? (
                      <td className="border-b border-line px-3 py-2 text-right">
                        {l.hours === null ? (
                          <form action={removeLine.bind(null, id, l.id)}><button className="btn btn-secondary btn-sm btn-danger !min-h-9" aria-label={`Remove ${l.description}`}>Remove</button></form>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
                <tr className="text-base">
                  <th scope="row" colSpan={3} className="px-3 py-4 text-right font-semibold">Total due</th>
                  <td className="px-3 py-4 text-right text-lg font-bold tabular-nums">{usd(inv.total_usd)}</td>
                  {draft && canEdit ? <td /> : null}
                </tr>
              </tbody>
            </table>
          </div>

          {draft && canEdit ? (
            <div className="flex flex-wrap items-start gap-2.5">
              <Reveal label="Add a line">
                <form action={addLine.bind(null, id)} className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-[3_1_220px]">
                    <label htmlFor="line-desc" className="label">Description</label>
                    <input id="line-desc" name="description" required maxLength={120} className="field" />
                  </div>
                  <div className="min-w-0 flex-[1_1_130px]">
                    <label htmlFor="line-amount" className="label">Amount (USD)</label>
                    <input id="line-amount" name="amount" type="number" inputMode="decimal" step="0.01" required className="field" />
                  </div>
                  <SubmitButton pending="Adding…">Add</SubmitButton>
                </form>
              </Reveal>
              <form action={refreshHours.bind(null, id, inv.client_id, inv.period_start)}>
                <SubmitButton className="btn btn-secondary" pending="Refreshing…">Refresh hours from the clock</SubmitButton>
              </form>
            </div>
          ) : null}

          {draft && canEdit ? (
            <form action={saveNotes.bind(null, id)} className="flex flex-col gap-2">
              <label htmlFor="notes" className="label">Notes on the invoice (optional)</label>
              <textarea id="notes" name="notes" rows={3} maxLength={700} defaultValue={inv.notes ?? ""} className="field !h-auto py-3" />
              <div><SubmitButton className="btn btn-secondary" pending="Saving…">Save notes</SubmitButton></div>
            </form>
          ) : inv.notes ? <div className="tile px-4 py-3.5 text-[15px] whitespace-pre-wrap break-words">{inv.notes}</div> : null}
        </Panel>

        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-[18px]">
          <Panel>
            <div className="px-1">
              <div className="row"><span className="flex-1 text-ink-2">Client</span><span className="min-w-0 text-right font-semibold break-words">{clientName}</span></div>
              <div className="row"><span className="flex-1 text-ink-2">Period</span><span className="font-semibold">{doc.period}</span></div>
              <div className="row"><span className="flex-1 text-ink-2">{draft ? "Would be due" : "Due"}</span><span className="font-semibold">{doc.dueOn}</span></div>
              {inv.sent_at ? (
                <div className="row"><span className="flex-1 text-ink-2">Sent</span><span className="min-w-0 text-right font-semibold break-words">{formatWhen(inv.sent_at, basics.timeZone)}<br /><span className="font-normal text-ink-2">{(inv.sent_to ?? []).join(", ")}</span></span></div>
              ) : null}
              {inv.status === "paid" ? (
                <div className="row"><span className="flex-1 text-ink-2">Paid</span><span className="min-w-0 text-right font-semibold break-words">{inv.paid_on}{inv.paid_note ? <><br /><span className="font-normal text-ink-2">{inv.paid_note}</span></> : null}</span></div>
              ) : null}
            </div>
          </Panel>

          {canEdit && draft ? (
            <Panel title="Send">
              <form action={sendInvoice.bind(null, id)} className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <label htmlFor="to" className="label">Email the PDF to</label>
                  <input id="to" name="to" required defaultValue={contactEmail ?? ""} placeholder="billing@client.com" className="field" />
                </div>
                <div className="hint">Sending locks the invoice. The amount cannot change after that.</div>
                <div><SubmitButton pending="Sending…">Send invoice</SubmitButton></div>
              </form>
              <form action={deleteDraft.bind(null, id, inv.period_start)}>
                <button className="btn btn-secondary btn-danger">Delete draft</button>
              </form>
            </Panel>
          ) : null}

          {canEdit && inv.status === "sent" ? (
            <Panel title="Payment">
              <form action={markPaid.bind(null, id)} className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <label htmlFor="paid_on" className="label">Paid on</label>
                    <input id="paid_on" name="paid_on" type="date" defaultValue={basics.today} max={basics.today} className="field" />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="note" className="label">How (optional)</label>
                    <input id="note" name="note" maxLength={120} placeholder="Wire, card…" className="field" />
                  </div>
                </div>
                <div><SubmitButton pending="Saving…">Mark as paid</SubmitButton></div>
              </form>
              <form action={voidInvoice.bind(null, id)}>
                <button className="btn btn-secondary btn-danger">Void this invoice</button>
              </form>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
