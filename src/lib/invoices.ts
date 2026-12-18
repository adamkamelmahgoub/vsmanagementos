import "server-only";
import { addDays } from "@/lib/pay-period";
import type { InvoiceDoc } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";
import { dayLabel, rangeLabel } from "@/lib/time";

export type InvoiceStatus = "draft" | "sent" | "paid" | "void";

export type Invoice = {
  id: string; number: string; client_id: string; period_start: string; period_end: string; status: InvoiceStatus;
  issued_on: string | null; due_on: string | null; sent_at: string | null; sent_to: string[] | null;
  paid_on: string | null; paid_note: string | null; notes: string | null; total_usd: number;
};
export type InvoiceLine = { id: string; description: string; hours: number | null; rate_usd: number | null; amount_usd: number };

export const usd = (n: number) => `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** How an invoice's state reads, with overdue worked out from today. */
export function invoiceState(inv: Pick<Invoice, "status" | "due_on" | "paid_on">, today: string): { label: string; tone: string } {
  if (inv.status === "paid") return { label: `Paid${inv.paid_on ? ` ${dayLabel(inv.paid_on)}` : ""}`, tone: "status status-ok" };
  if (inv.status === "void") return { label: "Void", tone: "status" };
  if (inv.status === "draft") return { label: "Draft", tone: "status status-warn" };
  if (inv.due_on && inv.due_on < today) return { label: `Overdue since ${dayLabel(inv.due_on)}`, tone: "status status-bad" };
  return { label: `Sent${inv.due_on ? `, due ${dayLabel(inv.due_on)}` : ""}`, tone: "status status-ok" };
}

/** Everything needed to show, print or email one invoice. Row level security limits it to people with Billing. */
export async function loadInvoice(id: string, today: string) {
  const supabase = await createClient();
  const [{ data: inv }, { data: lines }, { data: settings }] = await Promise.all([
    supabase.from("invoices").select("*").eq("id", id).maybeSingle(),
    supabase.from("invoice_lines").select("id, description, hours, rate_usd, amount_usd").eq("invoice_id", id).order("position").order("id"),
    supabase.from("settings").select("company_name, email_from_address, invoice_due_days").maybeSingle(),
  ]);
  if (!inv) return null;
  const [{ data: client }, { data: details }] = await Promise.all([
    supabase.from("clients").select("name").eq("id", inv.client_id).maybeSingle(),
    supabase.from("client_details").select("contact_name, contact_email").eq("client_id", inv.client_id).maybeSingle(),
  ]);
  const invoice = { ...inv, total_usd: Number(inv.total_usd) } as Invoice;
  const rows = (lines ?? []).map((l) => ({
    id: l.id, description: l.description, hours: l.hours === null ? null : Number(l.hours),
    rate_usd: l.rate_usd === null ? null : Number(l.rate_usd), amount_usd: Number(l.amount_usd),
  })) as InvoiceLine[];
  const issued = invoice.issued_on ?? today;
  const due = invoice.due_on ?? addDays(issued, Number(settings?.invoice_due_days ?? 14));
  const doc: InvoiceDoc = {
    company: settings?.company_name ?? "Victory Sync LLC", fromEmail: settings?.email_from_address ?? "info@victorysync.com",
    number: invoice.number, clientName: client?.name ?? "Client", contactName: details?.contact_name ?? null,
    issuedOn: dayLabel(issued) + " " + issued.slice(0, 4), dueOn: dayLabel(due) + " " + due.slice(0, 4),
    period: rangeLabel(invoice.period_start, invoice.period_end) + " " + invoice.period_end.slice(0, 4),
    lines: rows.map((l) => ({ description: l.description, hours: l.hours, rate: l.rate_usd, amount: l.amount_usd })),
    total: invoice.total_usd, notes: invoice.notes,
  };
  return { invoice, lines: rows, doc, clientName: client?.name ?? "Client", contactEmail: details?.contact_email ?? null, contactName: details?.contact_name ?? null };
}
