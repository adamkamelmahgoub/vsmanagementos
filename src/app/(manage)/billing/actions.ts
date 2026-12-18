"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireArea } from "@/lib/auth";
import { esc, layout, p, rowsTable, sendEmail } from "@/lib/email";
import { field, finish, numberField } from "@/lib/flash";
import { loadInvoice, usd } from "@/lib/invoices";
import { invoicePdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function buildDraft(client: string, period: string): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("build_invoice", { p_client: client, p_start: period });
  revalidatePath("/billing", "layout");
  if (error) finish(`/billing?period=${period}`, error.message);
  redirect(`/billing/${data}`);
}

export async function buildAll(period: string, clients: string[]): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const results = await Promise.all(clients.map((c) => supabase.rpc("build_invoice", { p_client: c, p_start: period })));
  const failed = results.filter((r) => r.error);
  revalidatePath("/billing", "layout");
  finish(`/billing?period=${period}`,
    failed.length ? `${failed.length} could not be created. First problem: ${failed[0].error!.message}` : null,
    `Created ${results.length - failed.length} draft${results.length - failed.length === 1 ? "" : "s"}.`);
}

export async function refreshHours(id: string, client: string, period: string): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("build_invoice", { p_client: client, p_start: period });
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message, "Hours refreshed from the clock.");
}

export async function addLine(id: string, form: FormData): Promise<void> {
  await requireArea("billing", true);
  const amount = numberField(form, "amount");
  const description = field(form, "description");
  if (!description) finish(`/billing/${id}`, "Describe the line.");
  if (amount === null || amount === 0) finish(`/billing/${id}`, "Enter an amount. Use a minus sign for a discount.");
  const supabase = await createClient();
  const { error } = await supabase.from("invoice_lines").insert({ invoice_id: id, description, amount_usd: amount, position: 10 });
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message);
}

export async function removeLine(id: string, line: string): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.from("invoice_lines").delete().eq("id", line);
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message);
}

export async function saveNotes(id: string, form: FormData): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update({ notes: field(form, "notes") || null }).eq("id", id);
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message, "Saved.");
}

/** Emails one invoice as a PDF and marks it sent. Returns a problem in words, or null. */
async function sendOne(id: string, to: string[], today: string): Promise<string | null> {
  const found = await loadInvoice(id, today);
  if (!found) return "That invoice no longer exists.";
  const { invoice, doc, clientName, contactName } = found;
  if (invoice.status !== "draft") return `${invoice.number} was already sent.`;
  if (invoice.total_usd <= 0) return `${invoice.number} has nothing on it to bill.`;
  if (!to.length) return `${clientName} has no contact email. Add one on the client, or type an address.`;
  try {
    await sendEmail({
      to,
      subject: `Invoice ${invoice.number} from ${doc.company}`,
      text: `Hi${contactName ? ` ${contactName.split(" ")[0]}` : ""},\n\nYour invoice ${invoice.number} for ${doc.period} is attached.\n\nTotal due: ${usd(invoice.total_usd)}\nDue: ${doc.dueOn}\n\nThank you,\n${doc.company}`,
      html: layout(`Invoice ${invoice.number}`, [
        p(`Hi${contactName ? ` ${esc(contactName.split(" ")[0])}` : ""}, your invoice for ${esc(doc.period)} is attached as a PDF.`),
        rowsTable([["Invoice", invoice.number], ["Period", doc.period], ["Due", doc.dueOn ?? "On receipt"], ["Total due", usd(invoice.total_usd), true]]),
        p(`Questions? Reply to this email.`),
      ].join("")),
      attachments: [{ filename: `${invoice.number}.pdf`, content: Buffer.from(invoicePdf(doc)) }],
    });
  } catch (e) {
    return `${invoice.number} could not be emailed: ${(e as Error).message}`;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_invoice_sent", { p_invoice: id, p_to: to });
  return error ? `${invoice.number} was emailed but could not be marked sent: ${error.message}` : null;
}

export async function sendInvoice(id: string, form: FormData): Promise<void> {
  await requireArea("billing", true);
  const to = [...new Set(field(form, "to").toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  const bad = to.find((x) => !EMAIL.test(x));
  if (bad) finish(`/billing/${id}`, `"${bad}" is not an email address.`);
  const { today } = await getBasics();
  const problem = await sendOne(id, to, today);
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, problem, `Sent to ${to.join(", ")}.`);
}

/** Sends every draft of a period to each client's contact. */
export async function sendAll(period: string): Promise<void> {
  await requireArea("billing", true);
  const { today } = await getBasics();
  const supabase = await createClient();
  const { data: drafts } = await supabase.from("invoices").select("id, client_id").eq("period_start", period).eq("status", "draft");
  const { data: contacts } = await supabase.from("client_details").select("client_id, contact_email");
  const emailOf = new Map((contacts ?? []).map((c) => [c.client_id, c.contact_email]));
  const problems = (await Promise.all((drafts ?? []).map((d) => {
    const email = emailOf.get(d.client_id);
    return sendOne(d.id, email ? [email] : [], today);
  }))).filter(Boolean);
  revalidatePath("/billing", "layout");
  const sent = (drafts ?? []).length - problems.length;
  finish(`/billing?period=${period}`, problems.length ? problems.join(" ") : null, `Sent ${sent} invoice${sent === 1 ? "" : "s"}.`);
}

export async function markPaid(id: string, form: FormData): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_invoice_paid", { p_invoice: id, p_paid_on: field(form, "paid_on") || null, p_note: field(form, "note") || null });
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message, "Marked as paid.");
}

export async function voidInvoice(id: string): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_invoice", { p_invoice: id });
  revalidatePath("/billing", "layout");
  finish(`/billing/${id}`, error?.message, "Voided. The period can be invoiced again.");
}

export async function deleteDraft(id: string, period: string): Promise<void> {
  await requireArea("billing", true);
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").delete().eq("id", id);
  revalidatePath("/billing", "layout");
  if (error) finish(`/billing/${id}`, error.message);
  finish(`/billing?period=${period}`, null, "Draft deleted.");
}
