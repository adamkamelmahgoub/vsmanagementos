import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { describeAudit, formatWhen, type AuditEntry } from "@/lib/audit";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "History" };

const PAGE = 100;

export default async function HistoryPage({ searchParams }: PageProps<"/settings/history">) {
  await requireOwner();
  const { before } = await searchParams;
  const cursor = typeof before === "string" && /^\d+$/.test(before) ? Number(before) : null;

  const supabase = await createClient();
  let query = supabase.from("audit_log").select("*").order("id", { ascending: false }).limit(PAGE);
  if (cursor) query = query.lt("id", cursor);
  const [{ data }, { data: people }, { data: basics }] = await Promise.all([
    query,
    supabase.from("profiles").select("id, full_name"),
    supabase.rpc("company_basics").maybeSingle<{ timezone: string }>(),
  ]);
  const entries = (data ?? []) as AuditEntry[];
  const names = new Map<string, string>((people ?? []).map((p) => [p.id, p.full_name]));
  const timeZone = basics?.timezone ?? "Africa/Cairo";
  const lines = entries.map((e) => ({ id: e.id, at: e.at, text: describeAudit(e, names) })).filter((e) => e.text);

  return (
    <>
      <PageHeader title="History" subtitle="Settings">
        <Link href="/settings" className="btn btn-secondary">Back</Link>
      </PageHeader>
      <div className="glass px-6 py-4">
        <div className="hint pb-2">
          Every change is recorded with who made it, what it was before and after, and when. Nothing here can be edited or deleted.
        </div>
        {lines.length ? (
          <ol className="m-0 list-none p-0">
            {lines.map((l) => (
              <li key={l.id} className="row !py-3">
                <div className="min-w-0 flex-[3_1_260px] text-[15px] leading-[1.4]">{l.text}</div>
                <div className="flex-[1_1_150px] text-sm text-ink-2">{formatWhen(l.at, timeZone)}</div>
              </li>
            ))}
          </ol>
        ) : <div className="py-3 text-[15px] text-ink-3">Nothing here.</div>}
        {entries.length === PAGE ? (
          <div className="py-3">
            <Link href={`/settings/history?before=${entries[entries.length - 1].id}`} className="btn btn-secondary btn-sm">Older</Link>
          </div>
        ) : null}
      </div>
    </>
  );
}
