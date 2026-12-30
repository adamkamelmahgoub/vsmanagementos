import type { ReactNode } from "react";

/** The strip of headline numbers at the top of a screen. */
export function Stats({ children }: { children: ReactNode }) {
  return <div className="glass grid grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] p-2">{children}</div>;
}

export function Stat({ label, value, unit, sub }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode }) {
  return (
    <div className="min-w-0 px-3 py-4 sm:px-5">
      <div className="text-sm text-ink-2">{label}</div>
      <div className="mt-1 text-[26px] font-semibold tracking-[-0.02em] break-words">
        {value}{unit ? <span className="text-[17px] font-medium text-ink-2"> {unit}</span> : null}
      </div>
      {sub ? <div className="mt-0.5 text-[13px] text-ink-2">{sub}</div> : null}
    </div>
  );
}

/** A glass panel with a heading and an optional action on the right. */
export function Panel({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass flex min-w-0 flex-col gap-2.5 p-[22px] ${className}`}>
      {title || action ? (
        <div className="mx-1 mb-1 flex flex-wrap items-center justify-between gap-3">
          {title ? <h2 className="m-0 text-xl font-semibold tracking-[-0.01em]">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="tile px-4 py-3.5 text-[15px] leading-[1.45] text-ink-3">{children}</div>;
}

/** Messages carried in the address after a form is sent: ?error=... or ?ok=... */
export function Flash({ params }: { params: Record<string, string | string[] | undefined> }) {
  const error = typeof params.error === "string" ? params.error : null;
  const ok = typeof params.ok === "string" ? params.ok : null;
  if (error) return <div className="notice notice-bad" role="alert">{error}</div>;
  if (ok) return <div className="notice notice-ok" role="status">{ok}</div>;
  return null;
}

/** A progress bar with its meaning in words beside it, never colour alone. */
export function Progress({ share, label }: { share: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
  return (
    <div
      role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}
      className="h-2.5 w-full overflow-hidden rounded-full bg-[rgba(20,20,43,.1)]"
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}

export const TONE: Record<"ok" | "warn" | "bad" | "none", string> = {
  ok: "status status-ok", warn: "status status-warn", bad: "status status-bad", none: "status",
};

/** A form that opens in place, for small "add" forms. */
export function Reveal({ label, children, primary = false }: { label: string; children: ReactNode; primary?: boolean }) {
  return (
    <details className="group min-w-0">
      <summary className={`btn ${primary ? "btn-primary" : "btn-secondary"} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{label}</summary>
      <div className="tile mt-3 p-4">{children}</div>
    </details>
  );
}
