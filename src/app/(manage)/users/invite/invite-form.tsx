"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { inviteUser } from "../actions";

export function InviteForm({ roles, initial, from, clients, client }: {
  roles: { value: string; label: string; hint: string }[]; initial: string; from: "users" | "agents";
  clients: { id: string; name: string }[]; client: string;
}) {
  const [state, action] = useActionState(inviteUser, {});
  // Kept in state so a refused invite does not wipe what was typed.
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(roles.some((r) => r.value === initial) ? initial : roles[0]?.value ?? "");
  const [clientId, setClientId] = useState(client);
  return (
    <form action={action} className="glass flex max-w-[560px] flex-col gap-5 p-6">
      <FormMessage state={state} />
      <input type="hidden" name="from" value={from} />
      <div className="flex flex-col gap-2">
        <label htmlFor="full_name" className="label">Name</label>
        <input id="full_name" name="full_name" required maxLength={120} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} className="field" />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" required autoComplete="off" placeholder="name@email.com" value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
        <div className="hint">They log in with this address. It cannot be changed later.</div>
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="label mb-2">Role</legend>
        {roles.map((r) => (
          <label key={r.value} className="tile flex min-h-11 cursor-pointer items-start gap-3 px-4 py-3">
            <input type="radio" name="role" value={r.value} required checked={role === r.value} onChange={() => setRole(r.value)} className="mt-1 h-4 w-4 accent-accent" />
            <span>
              <span className="block text-[15px] font-semibold">{r.label}</span>
              <span className="block text-sm text-ink-2">{r.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {role === "client_viewer" ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="client_id" className="label">Client</label>
          <select id="client_id" name="client_id" required value={clientId} onChange={(e) => setClientId(e.target.value)} className="field">
            <option value="" disabled>Choose</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="hint">They see this client&apos;s shared results only. Never pay, cost, profit or another client.</div>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2.5">
        <SubmitButton pending="Sending…">Send invite</SubmitButton>
        <Link href={from === "agents" ? "/agents" : "/users"} className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
