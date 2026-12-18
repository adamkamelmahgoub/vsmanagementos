"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { saveAgent, savePay } from "../../actions";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type AgentValues = {
  id: string; phone: string; limit: string; defaultLimit: number;
  shiftStart: string; shiftEnd: string; shiftDays: number[]; teamLeadId: string; clientId: string;
};

export function AgentForm({ values, clients, leads }: {
  values: AgentValues;
  clients: { id: string; name: string }[];
  leads: { id: string; name: string }[];
}) {
  const [state, action] = useActionState(saveAgent.bind(null, values.id), {});
  const [phone, setPhone] = useState(values.phone);
  const [limit, setLimit] = useState(values.limit);
  const [start, setStart] = useState(values.shiftStart);
  const [end, setEnd] = useState(values.shiftEnd);
  const [days, setDays] = useState(values.shiftDays);
  const [lead, setLead] = useState(values.teamLeadId);
  const [client, setClient] = useState(values.clientId);
  const [newClient, setNewClient] = useState("");

  return (
    <form action={action} className="glass flex flex-col gap-5 p-6">
      <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Details</h2>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="client_id" className="label">Client</label>
          <select id="client_id" name="client_id" value={client} onChange={(e) => setClient(e.target.value)} className="field">
            <option value="">No client</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="new">Add a new client…</option>
          </select>
        </div>
        <div className={`flex flex-col gap-2 ${client === "new" ? "" : "hidden"}`}>
          <label htmlFor="new_client" className="label">New client name</label>
          <input id="new_client" name="new_client" maxLength={120} value={newClient} onChange={(e) => setNewClient(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="phone" className="label">Phone</label>
          <input id="phone" name="phone" type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="daily_limit_hours" className="label">Daily limit (hours)</label>
          <input
            id="daily_limit_hours" name="daily_limit_hours" type="number" inputMode="decimal" step="0.25" min={0.25} max={24}
            value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={`Default: ${values.defaultLimit}`} className="field"
          />
          <div className="hint">Leave empty to use the company default. Going over raises a flag; it never stops the clock.</div>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="shift_start" className="label">Shift starts</label>
          <input id="shift_start" name="shift_start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="shift_end" className="label">Shift ends</label>
          <input id="shift_end" name="shift_end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="field" />
          <div className="hint">In the company time zone. A shift may end after midnight.</div>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="team_lead_id" className="label">Team lead</label>
          <select id="team_lead_id" name="team_lead_id" value={lead} onChange={(e) => setLead(e.target.value)} className="field">
            <option value="">None</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className="label mb-2">Shift days</legend>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((d, i) => (
            <label key={d} className="tile flex min-h-11 cursor-pointer items-center gap-2 px-3.5 text-[15px]">
              <input
                type="checkbox" name="shift_days" value={i + 1} className="h-4 w-4 accent-accent"
                checked={days.includes(i + 1)}
                onChange={(e) => setDays((w) => (e.target.checked ? [...w, i + 1] : w.filter((x) => x !== i + 1)))}
              />
              {d}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2.5">
        <SubmitButton>Save details</SubmitButton>
        <Link href={`/agents/${values.id}`} className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}

export function PayForm({ id, rate, payout, waiting }: { id: string; rate: string; payout: string; waiting: string | null }) {
  const [state, action] = useActionState(savePay.bind(null, id), {});
  const [r, setR] = useState(rate);
  const [p, setP] = useState(payout);
  return (
    <form id="pay" action={action} className="glass flex scroll-mt-6 flex-col gap-5 p-6">
      <div>
        <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Pay</h2>
        <div className="hint mt-1">Only people with Payroll access and the agent see this.</div>
      </div>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="hourly_rate_egp" className="label">Hourly rate (EGP)</label>
          <input id="hourly_rate_egp" name="hourly_rate_egp" type="number" inputMode="decimal" step="0.01" min={0} value={r} onChange={(e) => setR(e.target.value)} placeholder="Not set" className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="starts" className="label">A new rate starts</label>
          <select id="starts" name="starts" defaultValue="next" className="field">
            <option value="next">Next pay period</option>
            <option value="now">This pay period</option>
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="payout_method" className="label">Paid by</label>
          <input id="payout_method" name="payout_method" maxLength={120} value={p} onChange={(e) => setP(e.target.value)} placeholder="For example: bank transfer" className="field" />
        </div>
      </div>
      {waiting ? <div className="hint">{waiting}</div> : null}
      <div className="hint">A rate covers a whole pay period. Periods that are already approved keep the rate they had.</div>
      <div><SubmitButton>Save pay</SubmitButton></div>
    </form>
  );
}
