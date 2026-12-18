"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-bits";
import { addNote } from "../actions";

export function NoteForm({ id }: { id: string }) {
  const [state, action] = useActionState(addNote.bind(null, id), {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label htmlFor="body" className="label">Add a note</label>
      <textarea id="body" name="body" required maxLength={2000} rows={3} className="field !h-auto py-3" />
      <FormMessage state={state} />
      <div><SubmitButton className="btn btn-secondary" pending="Adding…">Add note</SubmitButton></div>
    </form>
  );
}
