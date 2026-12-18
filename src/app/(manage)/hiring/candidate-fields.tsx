type Values = { full_name?: string; email?: string | null; phone?: string | null; role?: string; notes?: string | null };

/** The fields of a candidate, shared by the add form and the edit form. */
export function CandidateFields({ candidate }: { candidate?: Values }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="full_name" className="label">Name</label>
          <input id="full_name" name="full_name" required maxLength={120} defaultValue={candidate?.full_name ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="role" className="label">Role</label>
          <input id="role" name="role" maxLength={80} defaultValue={candidate?.role ?? "Agent"} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" maxLength={200} defaultValue={candidate?.email ?? ""} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="phone" className="label">Phone</label>
          <input id="phone" name="phone" type="tel" maxLength={40} defaultValue={candidate?.phone ?? ""} className="field" />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="notes" className="label">Notes</label>
        <textarea id="notes" name="notes" rows={3} maxLength={3000} defaultValue={candidate?.notes ?? ""} className="field !h-auto py-3" />
      </div>
    </>
  );
}
