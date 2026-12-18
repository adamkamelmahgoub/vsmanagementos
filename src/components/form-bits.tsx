"use client";

import { useFormStatus } from "react-dom";
import type { CSSProperties, ReactNode } from "react";

export function SubmitButton({ children, className = "btn btn-primary", pending = "Saving…", style }: {
  children: ReactNode; className?: string; pending?: string; style?: CSSProperties;
}) {
  const status = useFormStatus();
  return (
    <button className={className} style={style} disabled={status.pending}>
      {status.pending ? pending : children}
    </button>
  );
}

export function FormMessage({ state }: { state: { error?: string; ok?: string } }) {
  if (state.error) return <div className="notice notice-bad" role="alert">{state.error}</div>;
  if (state.ok) return <div className="notice notice-ok" role="status">{state.ok}</div>;
  return null;
}
