import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireOwner } from "@/lib/auth";
import { businessDate } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm, type SettingsValues } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireOwner();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("settings")
    .select("*")
    .maybeSingle();

  const zones = Intl.supportedValuesOf("timeZone");
  if (data && !zones.includes(data.timezone)) zones.unshift(data.timezone);

  return (
    <>
      <PageHeader title="Settings" subtitle="How the company runs">
        <Link href="/settings/history" className="btn btn-secondary">History</Link>
      </PageHeader>
      {data ? (
        <SettingsForm
          values={{
            ...data,
            default_daily_limit_hours: Number(data.default_daily_limit_hours),
            egp_per_usd: data.egp_per_usd === null ? null : Number(data.egp_per_usd),
            idle_minutes: Number(data.idle_minutes ?? 30),
            commission_percent: Number(data.commission_percent ?? 10),
            invoice_due_days: Number(data.invoice_due_days ?? 14),
          } as SettingsValues}
          zones={zones}
          today={businessDate(new Date(), data.timezone)}
        />
      ) : (
        <div className="notice notice-bad" role="alert">{error?.message ?? "Settings could not be loaded."}</div>
      )}
    </>
  );
}
