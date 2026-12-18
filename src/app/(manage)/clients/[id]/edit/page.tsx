import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/form-bits";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { saveClient } from "../../actions";

export const metadata: Metadata = { title: "Edit client" };

export default async function EditClient({ params, searchParams }: PageProps<"/clients/[id]/edit">) {
  await requireArea("clients", true);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: client }, { data: d }] = await Promise.all([
    supabase.from("clients").select("id, name, is_active").eq("id", id).maybeSingle(),
    supabase.from("client_details").select("*").eq("client_id", id).maybeSingle(),
  ]);
  if (!client) notFound();
  const host = env.appUrl.replace(/^https?:\/\//, "");

  return (
    <>
      <div className="px-1.5 pt-2.5"><Link href={`/clients/${id}`} className="text-[15px] font-medium">Back to {client.name}</Link></div>
      <PageHeader title={client.name} subtitle="Edit client" />
      <Flash params={await searchParams} />

      <form action={saveClient.bind(null, id)} className="glass flex max-w-[760px] flex-col gap-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor="name" className="label">Client name</label>
            <input id="name" name="name" required maxLength={120} defaultValue={client.name} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="service" className="label">Service</label>
            <input id="service" name="service" maxLength={120} defaultValue={d?.service ?? ""} placeholder="For example: outbound appointment setting" className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="contact_name" className="label">Contact name</label>
            <input id="contact_name" name="contact_name" maxLength={120} defaultValue={d?.contact_name ?? ""} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="contact_email" className="label">Contact email</label>
            <input id="contact_email" name="contact_email" type="email" maxLength={200} defaultValue={d?.contact_email ?? ""} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="bill_rate_usd" className="label">Bill rate (USD per hour)</label>
            <input id="bill_rate_usd" name="bill_rate_usd" type="number" inputMode="decimal" min={0} step="0.01" defaultValue={d?.bill_rate_usd ?? ""} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="start_date" className="label">Start date</label>
            <input id="start_date" name="start_date" type="date" defaultValue={d?.start_date ?? ""} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="next_date" className="label">Next date (review, renewal…)</label>
            <input id="next_date" name="next_date" type="date" defaultValue={d?.next_date ?? ""} className="field" />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="next_move" className="label">Next move</label>
          <textarea id="next_move" name="next_move" rows={2} maxLength={600} defaultValue={d?.next_move ?? ""} className="field !h-auto py-3" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="script_notes" className="label">Script and notes</label>
          <textarea id="script_notes" name="script_notes" rows={6} maxLength={8000} defaultValue={d?.script_notes ?? ""} className="field !h-auto py-3" />
        </div>

        <fieldset className="tile m-0 flex flex-col gap-3 border-0 p-4">
          <legend className="sr-only">Public results page</legend>
          <label className="flex items-center gap-3 text-[15px] font-semibold">
            <input type="checkbox" name="public_page" defaultChecked={d?.public_page ?? false} className="switch" />
            <span>Public results page, open with no login</span>
          </label>
          <div className="flex flex-col gap-2">
            <label htmlFor="public_slug" className="label">Page address</label>
            <input id="public_slug" name="public_slug" maxLength={60} defaultValue={d?.public_slug ?? ""} placeholder="acme" className="field" aria-describedby="slug-help" />
            <div id="slug-help" className="hint">
              The page is at {host}/r/address, and at address.victorysync.com/client once that domain points here.
              It shows only the metrics marked for the client. It never shows pay, cost, profit or another client.
            </div>
          </div>
        </fieldset>

        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" name="is_active" defaultChecked={client.is_active} className="switch" />
          <span>Active client</span>
        </label>

        <div className="flex flex-wrap gap-2.5">
          <SubmitButton>Save client</SubmitButton>
          <Link href={`/clients/${id}`} className="btn btn-secondary">Cancel</Link>
        </div>
      </form>
    </>
  );
}
