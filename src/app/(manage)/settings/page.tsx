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
    .select("company_name, timezone, pay_period_anchor, pay_period_days, workdays, default_daily_limit_hours, egp_per_usd, email_from_name, email_from_address")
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
