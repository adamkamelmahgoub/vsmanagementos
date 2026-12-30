"use client";

import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { assignClient } from "@/app/(manage)/agents/actions";

type Option = { id: string; name: string };

function Choice({ agent, clientId, clients }: { agent: { id: string; name: string }; clientId: string | null; clients: Option[] }) {
  const router = useRouter();
  const { pending } = useFormStatus();
  return (
    <select
      name="client_id" defaultValue={clientId ?? ""} disabled={pending} title="The client this agent works for" aria-label={`Client for ${agent.name}`}
      className="field !h-11 !rounded-[14px] !px-3 !text-[15px]"
      onChange={(e) => {
        if (e.target.value === "new") router.push(`/agents/${agent.id}/edit`);
        else e.target.form?.requestSubmit();
      }}
    >
      <option value="">No client</option>
      {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      <option value="new">Add a new client…</option>
    </select>
  );
}

/** Picks the client an agent works for. Saves as soon as it is changed. */
export function ClientSelect({ agent, clientId, clients, back }: {
  agent: { id: string; name: string }; clientId: string | null; clients: Option[]; back: string;
}) {
  return (
    <form key={clientId ?? "none"} action={assignClient.bind(null, agent.id, back)} className="min-w-0">
      <Choice agent={agent} clientId={clientId} clients={clients} />
    </form>
  );
}
