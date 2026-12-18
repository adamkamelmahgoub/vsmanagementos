"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-bits";
import { fixDay } from "../actions";

export function FixForm(props: {
  agent: string; date: string; request: string; back: string;
  clockIn: string; clockOut: string; breakMinutes: string; hasHours: boolean; absent: boolean;
}) {
  const [state, action] = useActionState(fixDay, {});
  const [clockIn, setIn] = useState(props.clockIn);
  const [clockOut, setOut] = useState(props.clockOut);
  const [brk, setBrk] = useState(props.breakMinutes);
  const [note, setNote] = useState("");
  const overnight = clockIn && clockOut && clockOut <= clockIn;

  return (
    <form action={action} className="glass flex flex-col gap-5 p-6">
      <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">Correct this day</h2>
      <input type="hidden" name="agent" value={props.agent} />
      <input type="hidden" name="date" value={props.date} />
      <input type="hidden" name="request" value={props.request} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor="clock_in" className="label">Clock in</label>
          <input id="clock_in" name="clock_in" type="time" value={clockIn} onChange={(e) => setIn(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="clock_out" className="label">Clock out</label>
          <input id="clock_out" name="clock_out" type="time" value={clockOut} onChange={(e) => setOut(e.target.value)} className="field" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="break_minutes" className="label">Unpaid break (minutes)</label>
          <input id="break_minutes" name="break_minutes" type="number" inputMode="numeric" min={0} max={1440} value={brk} onChange={(e) => setBrk(e.target.value)} placeholder="0" className="field" />
        </div>
      </div>
      <div className="hint" aria-live="polite">
        Times are in the company time zone.
        {overnight ? " The clock out is the next morning; the whole shift still counts under this day." : ""}
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="note" className="label">Note (required)</label>
        <textarea id="note" name="note" required rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="field !h-auto py-3" />
        <div className="hint">Why the change is being made. It is kept with the correction, with your name and the old and new times.</div>
      </div>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2.5">
        <button name="intent" value="save" className="btn btn-primary">Save times</button>
        {props.hasHours || props.absent ? (
          <button name="intent" value="clear" className="btn btn-secondary">Set to no hours</button>
        ) : null}
        {!props.absent ? <button name="intent" value="absent" className="btn btn-secondary">Mark absent</button> : null}
        {props.request ? <button name="intent" value="decline" className="btn btn-secondary btn-danger">Decline request</button> : null}
        <Link href={props.back} className="btn btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
