import "server-only";
import { Resend } from "resend";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

const FALLBACK_FROM = "Victory Sync <info@victorysync.com>";

async function sender(): Promise<string> {
  try {
    const { data } = await createAdminClient()
      .from("settings").select("email_from_name, email_from_address").maybeSingle();
    if (data?.email_from_address) return `${data.email_from_name} <${data.email_from_address}>`;
  } catch {
    // fall through
  }
  return FALLBACK_FROM;
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function layout(title: string, body: string, width = 480): string {
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#E9ECF7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif;color:#14142B">
<div style="max-width:${width}px;margin:0 auto;background:#ffffff;border-radius:24px;padding:32px 28px">
<div style="width:44px;height:44px;border-radius:13px;background:#4F3BE0;color:#fff;font-weight:700;font-size:15px;line-height:44px;text-align:center">VS</div>
<h1 style="margin:20px 0 8px;font-size:24px;letter-spacing:-0.02em">${esc(title)}</h1>
${body}
</div>
<div style="max-width:${width}px;margin:16px auto 0;text-align:center;font-size:13px;color:#4B4E60">Victory Sync LLC</div>
</body></html>`;
}

export const p = (text: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#33364A">${text}</p>`;

export type Attachment = { filename: string; content: Buffer };

export async function sendEmail(input: { to: string | string[]; subject: string; html: string; text: string; attachments?: Attachment[] }) {
  if (!env.resendKey) throw new Error("RESEND_API_KEY is not set");
  const resend = new Resend(env.resendKey);
  const { data, error } = await resend.emails.send({ from: await sender(), ...input });
  if (error) throw new Error(`Resend: ${error.message}`);
  return data?.id ?? null;
}

export function sendLoginCode(to: string, code: string) {
  return sendEmail({
    to,
    subject: `${code} is your Victory Sync login code`,
    text: `Your Victory Sync login code is ${code}\n\nIt works once and expires soon. If you did not ask for it, ignore this email.`,
    html: layout("Your login code", [
      p("Enter this code to log in to Victory Sync."),
      `<div style="margin:0 0 20px;padding:18px;border-radius:16px;background:#F1EFFE;font-size:34px;font-weight:700;letter-spacing:0.3em;text-align:center;color:#14142B">${esc(code)}</div>`,
      p("It works once and expires soon. If you did not ask for it, you can ignore this email."),
    ].join("")),
  });
}

export function sendInvite(to: string, name: string, invitedBy: string) {
  const url = `${env.appUrl}/login`;
  return sendEmail({
    to,
    subject: "Your Victory Sync login",
    text: `Hi ${name},\n\n${invitedBy} gave you a login to Victory Sync.\n\nGo to ${url} and enter this email address. We will email you a 6 digit code. There is no password.`,
    html: layout(`Hi ${name}`, [
      p(`${esc(invitedBy)} gave you a login to Victory Sync.`),
      p(`Enter this email address on the login page and we will send you a 6 digit code. There is no password.`),
      `<a href="${esc(url)}" style="display:inline-block;padding:14px 26px;border-radius:999px;background:#4F3BE0;color:#ffffff;font-weight:600;font-size:16px;text-decoration:none">Log in</a>`,
    ].join("")),
  });
}

/** A two-column table of label and value rows, for payslips and summaries. */
export function rowsTable(rows: [string, string, boolean?][]): string {
  return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 20px">${rows.map(([label, value, strong]) =>
    `<tr><td style="padding:11px 0;border-bottom:1px solid #E6E8F0;font-size:15px;color:#4B4E60">${esc(label)}</td><td style="padding:11px 0;border-bottom:1px solid #E6E8F0;font-size:15px;text-align:right;font-weight:${strong ? 700 : 600};color:#14142B">${esc(value)}</td></tr>`).join("")}</table>`;
}

export type PayslipData = {
  agent_name: string; company: string; period_start: string; period_end: string;
  hours: number; rate_egp: number; base_egp: number; bonus_egp: number; deduction_egp: number; total_egp: number;
  detail: { kind: "bonus" | "deduction"; label: string; amount: number }[];
  paid_on: string; paid_method: string;
};

const egp = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(n))} EGP`;

export function payslipRows(d: PayslipData, range: string): [string, string, boolean?][] {
  return [
    ["Pay period", range],
    [`Hours (${Number(d.hours).toFixed(2)} at ${egp(d.rate_egp)} per hour)`, egp(d.base_egp)],
    ...(d.detail ?? []).map((x): [string, string] => [x.label, `${x.kind === "deduction" ? "- " : "+ "}${egp(x.amount)}`]),
    ["Total paid", egp(d.total_egp), true],
    ["Paid on", d.paid_on],
    ["Paid by", d.paid_method],
  ];
}

export function sendPayslip(to: string, d: PayslipData, range: string) {
  const rows = payslipRows(d, range);
  return sendEmail({
    to,
    subject: `Your payslip, ${range}`,
    text: `Hi ${d.agent_name},\n\n${rows.map(([a, b]) => `${a}: ${b}`).join("\n")}\n\nYou can see every payslip in the Pay tab at ${env.appUrl}/agent/pay`,
    html: layout("Your payslip", [
      p(`Hi ${esc(d.agent_name.split(" ")[0])}, you have been paid for ${esc(range)}.`),
      rowsTable(rows),
      p(`Every payslip is kept in the Pay tab of the app.`),
    ].join("")),
  });
}
