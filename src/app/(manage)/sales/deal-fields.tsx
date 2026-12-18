type DealValues = {
  company?: string; contact_name?: string | null; contact_email?: string | null;
  monthly_value_usd?: number; caller_id?: string | null; notes?: string | null;
};

/** The fields of a deal, shared by the add form and the edit form. */
export function DealFields({ deal, callers }: { deal?: DealValues; callers: { id: string; full_name: string }[] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="company" className="label">Company</label>
          <input id="company" name="company" required maxLength={120} defaultValue={deal?.company ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="monthly_value_usd" className="label">Worth per month (USD)</label>
          <input id="monthly_value_usd" name="monthly_value_usd" type="number" inputMode="decimal" min={0} step="0.01" defaultValue={deal?.monthly_value_usd ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="contact_name" className="label">Contact name</label>
          <input id="contact_name" name="contact_name" maxLength={120} defaultValue={deal?.contact_name ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="contact_email" className="label">Contact email</label>
          <input id="contact_email" name="contact_email" type="email" maxLength={200} defaultValue={deal?.contact_email ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="caller_id" className="label">Caller who earns the commission</label>
          <select id="caller_id" name="caller_id" defaultValue={deal?.caller_id ?? ""} className="field">
            <option value="">Nobody</option>
            {callers.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="notes" className="label">Notes</label>
        <textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={deal?.notes ?? ""} className="field !h-auto py-3" />
      </div>
    </>
  );
}

