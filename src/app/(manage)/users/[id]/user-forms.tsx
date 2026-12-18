"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { savePermissions, updateDetails } from "../actions";

export function DetailsForm(props: {
  id: string; name: string; email: string; role: string;
  roles: { value: string; label: string }[]; canEdit: boolean; canChangeRole: boolean;
  clients: { id: string; name: string }[]; clientId: string | null;
}) {
  const [state, action] = useActionState(updateDetails.bind(null, props.id), {});
  return (
    <form action={action} className="glass flex flex-col gap-5 p-6">
      <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Details</h2>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="full_name" className="label">Name</label>
          <input id="full_name" name="full_name" required maxLength={120} defaultValue={props.name} disabled={!props.canEdit} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="label">Email</label>
          <input id="email" value={props.email} readOnly className="field text-ink-2" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="role" className="label">Role</label>
          <select id="role" name="role" defaultValue={props.role} disabled={!props.canChangeRole} className="field">
            {props.roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <div className="hint">
            {props.canChangeRole
              ? "Changing the role resets the switches below to that role's defaults."
              : "Only the owner can change a role."}
          </div>
        </div>
        {props.role === "client_viewer" ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="client_id" className="label">Client</label>
            <select id="client_id" name="client_id" defaultValue={props.clientId ?? ""} disabled={!props.canEdit} className="field">
              <option value="">Not linked yet</option>
              {props.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <div className="hint">They see this client&apos;s shared results only.</div>
          </div>
        ) : null}
      </div>
      {props.canEdit ? <div><SubmitButton>Save details</SubmitButton></div> : null}
    </form>
  );
}

export type SwitchRow = { area: string; label: string; view: boolean; edit: boolean; allowed: boolean; note?: string };

export function PermissionsForm({ id, rows, canEdit }: { id: string; rows: SwitchRow[]; canEdit: boolean }) {
  const [state, action] = useActionState(savePermissions.bind(null, id), {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div role="table" aria-label="Access by area">
        <div role="row" className="flex items-center gap-3 border-b border-line pb-2 text-[13px] font-medium text-ink-2">
          <div role="columnheader" className="flex-1">Area</div>
          <div role="columnheader" className="w-16 text-center">View</div>
          <div role="columnheader" className="w-16 text-center">Edit</div>
        </div>
        {rows.map((r) => (
          <div role="row" key={r.area} className="flex min-h-14 items-center gap-3 border-b border-line last:border-b-0">
            <div role="cell" className="flex-1 text-[15px] font-medium">
              {r.label}
              {r.note ? <div className="text-[13px] font-normal text-ink-2">{r.note}</div> : null}
            </div>
            <div role="cell" className="flex w-16 justify-center">
              <input
                type="checkbox" role="switch" className="switch" name={`view_${r.area}`}
                defaultChecked={r.view} disabled={!canEdit || !r.allowed} aria-label={`${r.label}: view`}
              />
            </div>
            <div role="cell" className="flex w-16 justify-center">
              <input
                type="checkbox" role="switch" className="switch" name={`edit_${r.area}`}
                defaultChecked={r.edit} disabled={!canEdit || !r.allowed} aria-label={`${r.label}: edit`}
              />
            </div>
          </div>
        ))}
      </div>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Save access</SubmitButton>
          <span className="hint">Turning Edit on also turns View on.</span>
        </div>
      ) : null}
    </form>
  );
}
