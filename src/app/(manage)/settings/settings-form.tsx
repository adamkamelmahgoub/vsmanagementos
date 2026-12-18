"use client";

import { useActionState, useMemo, useState, type ReactNode } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { periodFor } from "@/lib/pay-period";
import { saveSettings } from "./actions";

export type SettingsValues = {
  company_name: string; timezone: string; pay_period_anchor: string; pay_period_days: number;
  workdays: number[]; default_daily_limit_hours: number; egp_per_usd: number | null;
  email_from_name: string; email_from_address: string;
  idle_minutes: number; commission_percent: number; invoice_due_days: number;
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const nice = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(`${d}T00:00:00Z`));

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="glass flex flex-col gap-4 p-6">
      <div>
        <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">{title}</h2>
        {hint ? <div className="hint mt-1">{hint}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SettingsForm({ values, zones, today }: { values: SettingsValues; zones: string[]; today: string }) {
  const [state, action] = useActionState(saveSettings, {});
  const [company, setCompany] = useState(values.company_name);
  const [zone, setZone] = useState(values.timezone);
  const [anchor, setAnchor] = useState(values.pay_period_anchor);
  const [days, setDays] = useState(String(values.pay_period_days));
  const [workdays, setWorkdays] = useState(values.workdays);
  const [limit, setLimit] = useState(String(values.default_daily_limit_hours));
  const [rate, setRate] = useState(values.egp_per_usd === null ? "" : String(values.egp_per_usd));
  const [fromName, setFromName] = useState(values.email_from_name);
  const [fromAddress, setFromAddress] = useState(values.email_from_address);
  const [idle, setIdle] = useState(String(values.idle_minutes));
  const [commission, setCommission] = useState(String(values.commission_percent));
  const [due, setDue] = useState(String(values.invoice_due_days));

  const preview = useMemo(() => {
    try {
      const n = Number(days);
      if (!Number.isInteger(n) || n < 1 || n > 62 || !workdays.length) return null;
      return periodFor(today, { anchor, days: n, workdays });
    } catch {
      return null;
    }
  }, [anchor, days, workdays, today]);

  return (
    <form action={action} className="flex flex-col gap-[18px]">
      <div className="grid items-start gap-[18px] lg:grid-cols-2">
        <Card title="Company">
          <div className="flex flex-col gap-2">
            <label htmlFor="company_name" className="label">Company name</label>
            <input id="company_name" name="company_name" required value={company} onChange={(e) => setCompany(e.target.value)} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="timezone" className="label">Company time zone</label>
            <select id="timezone" name="timezone" value={zone} onChange={(e) => setZone(e.target.value)} className="field">
              {zones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </select>
            <div className="hint">Every date and time in the app is shown in this time zone. A shift belongs to the day it starts on here.</div>
          </div>
        </Card>

        <Card title="Pay periods" hint="The rule repeats from the first day, with no gaps.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="pay_period_anchor" className="label">First day of the first period</label>
              <input id="pay_period_anchor" name="pay_period_anchor" type="date" required value={anchor} onChange={(e) => setAnchor(e.target.value)} className="field" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pay_period_days" className="label">Length in days</label>
              <input id="pay_period_days" name="pay_period_days" type="number" inputMode="numeric" min={1} max={62} required value={days} onChange={(e) => setDays(e.target.value)} className="field" />
            </div>
          </div>
          <fieldset className="m-0 border-0 p-0">
            <legend className="label mb-2">Workdays</legend>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d, i) => (
                <label key={d} className="tile flex min-h-11 cursor-pointer items-center gap-2 px-3.5 text-[15px]">
                  <input
                    type="checkbox" name="workdays" value={i + 1} className="h-4 w-4 accent-accent"
                    checked={workdays.includes(i + 1)}
                    onChange={(e) => setWorkdays((w) => (e.target.checked ? [...w, i + 1] : w.filter((x) => x !== i + 1)))}
                  />
                  {d}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="tile px-4 py-3 text-[15px]" aria-live="polite">
            {preview
              ? <>Current period: <strong>{nice(preview.start)}</strong> to <strong>{nice(preview.end)}</strong>, {preview.workdays.length} workdays.</>
              : "Fill in the rule to see the current period."}
          </div>
        </Card>

        <Card title="Hours and money">
          <div className="flex flex-col gap-2">
            <label htmlFor="default_daily_limit_hours" className="label">Default daily limit (hours)</label>
            <input id="default_daily_limit_hours" name="default_daily_limit_hours" type="number" inputMode="decimal" step="0.25" min={0.25} max={24} required value={limit} onChange={(e) => setLimit(e.target.value)} className="field" />
            <div className="hint">Going over the limit raises a flag. It never stops the clock.</div>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="egp_per_usd" className="label">Exchange rate (EGP for 1 USD)</label>
            <input id="egp_per_usd" name="egp_per_usd" type="number" inputMode="decimal" step="0.0001" min={0} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Not set" className="field" />
            <div className="hint">Used to turn agent cost in EGP into USD for client profit.</div>
          </div>
        </Card>

        <Card title="Rules" hint="The numbers behind flags, commission and invoices.">
          <div className="flex flex-col gap-2">
            <label htmlFor="idle_minutes" className="label">Idle flag after (minutes)</label>
            <input id="idle_minutes" name="idle_minutes" type="number" inputMode="numeric" min={5} max={240} required value={idle} onChange={(e) => setIdle(e.target.value)} className="field" />
            <div className="hint">An agent who is clocked in and logs nothing for this long is flagged in Activity.</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="commission_percent" className="label">Sales commission (%)</label>
              <input id="commission_percent" name="commission_percent" type="number" inputMode="decimal" min={0} max={100} step="0.5" required value={commission} onChange={(e) => setCommission(e.target.value)} className="field" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="invoice_due_days" className="label">Invoices due after (days)</label>
              <input id="invoice_due_days" name="invoice_due_days" type="number" inputMode="numeric" min={0} max={120} required value={due} onChange={(e) => setDue(e.target.value)} className="field" />
            </div>
          </div>
          <div className="hint">Commission is this share of a new client&apos;s first month, worked out when a deal is won.</div>
        </Card>

        <Card title="Email sender" hint="Login codes, invites, reports and payslips are sent from this address through Resend.">
          <div className="flex flex-col gap-2">
            <label htmlFor="email_from_name" className="label">Sender name</label>
            <input id="email_from_name" name="email_from_name" required value={fromName} onChange={(e) => setFromName(e.target.value)} className="field" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="email_from_address" className="label">Sender address</label>
            <input id="email_from_address" name="email_from_address" type="email" required value={fromAddress} onChange={(e) => setFromAddress(e.target.value)} className="field" />
            <div className="hint">The domain must be verified in Resend, or emails will not send.</div>
          </div>
        </Card>
      </div>

      <FormMessage state={state} />
      <div><SubmitButton>Save settings</SubmitButton></div>
    </form>
  );
}
