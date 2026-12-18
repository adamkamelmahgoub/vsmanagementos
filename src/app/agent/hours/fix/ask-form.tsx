"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { askForFix } from "../../actions";

export function AskForm({ days, initial }: { days: { value: string; label: string }[]; initial: string }) {
  const [state, action] = useActionState(askForFix, {});
  const [date, setDate] = useState(initial);
  const [note, setNote] = useState("");
  const [clockIn, setIn] = useState("");
  const [clockOut, setOut] = useState("");

  return (
    <form action={action} className="glass flex max-w-[560px] flex-col gap-5 !rounded-[26px] p-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="date" className="label">Which day</label>
        <select id="date" name="date" value={date} onChange={(e) => setDate(e.target.value)} className="field">
          {days.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="note" className="label">What needs fixing</label>
        <textarea id="note" name="note" required rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="field !h-auto py-3" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="clock_in" className="label">I started at (optional)</label>
          <input id="clock_in" name="clock_in" type="time" value={clockIn} onChange={(e) => setIn(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="clock_out" className="label">I finished at (optional)</label>
          <input id="clock_out" name="clock_out" type="time" value={clockOut} onChange={(e) => setOut(e.target.value)} className="field" />
        </div>
      </div>
      <div className="hint">A manager checks it and changes your hours if it is right. You will see the answer on your Hours tab.</div>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2.5">
        <SubmitButton pending="Sending…">Send</SubmitButton>
        <Link href="/agent/hours" className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
