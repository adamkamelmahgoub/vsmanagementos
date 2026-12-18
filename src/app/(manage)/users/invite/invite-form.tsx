"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { inviteUser } from "../actions";

export function InviteForm({ roles }: { roles: { value: string; label: string; hint: string }[] }) {
  const [state, action] = useActionState(inviteUser, {});
  return (
    <form action={action} className="glass flex max-w-[560px] flex-col gap-5 p-6">
      <FormMessage state={state} />
      <div className="flex flex-col gap-2">
        <label htmlFor="full_name" className="label">Name</label>
        <input id="full_name" name="full_name" required maxLength={120} autoComplete="off" className="field" />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" required autoComplete="off" placeholder="name@email.com" className="field" />
        <div className="hint">They log in with this address. It cannot be changed later.</div>
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="label mb-2">Role</legend>
        {roles.map((r, i) => (
          <label key={r.value} className="tile flex min-h-11 cursor-pointer items-start gap-3 px-4 py-3">
            <input type="radio" name="role" value={r.value} required defaultChecked={i === roles.length - 2} className="mt-1 h-4 w-4 accent-accent" />
            <span>
              <span className="block text-[15px] font-semibold">{r.label}</span>
              <span className="block text-sm text-ink-2">{r.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2.5">
        <SubmitButton pending="Sending…">Send invite</SubmitButton>
        <Link href="/users" className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
