"use client";

import { useRef, useState } from "react";
import { formatValue, type Dimension, type MetricKind } from "@/lib/metric-math";
import { logNumber } from "./actions";

export type NumberRow = {
  id: string; name: string; kind: MetricKind; dimensions: Dimension[]; total: number; target: number | null;
  /** Today's totals per choice, keyed "dimension=choice". */
  split: Record<string, number>;
};

/**
 * The agent's numbers for the day. Plus and minus change the count on screen at once
 * and are sent a moment later, so quick taps feel instant and arrive as one entry.
 */
export function Numbers({ rows }: { rows: NumberRow[] }) {
  const [totals, setTotals] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.total])));
  const [splits, setSplits] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.split])));
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<Record<string, { delta: number; timer: ReturnType<typeof setTimeout> }>>({});

  function send(id: string, delta: number, dims: Record<string, string>, note: string) {
    return logNumber(id, delta, dims, note).then((res) => {
      if (!res.error) return true;
      // Put the count back to what the server has.
      setError(res.error);
      setTotals((t) => ({ ...t, [id]: Math.max(0, (t[id] ?? 0) - delta) }));
      return false;
    });
  }

  function step(id: string, delta: number) {
    if ((totals[id] ?? 0) + delta < 0) return;
    setError(null);
    setTotals((t) => ({ ...t, [id]: (t[id] ?? 0) + delta }));
    const p = pending.current[id];
    if (p) clearTimeout(p.timer);
    const sum = (p?.delta ?? 0) + delta;
    pending.current[id] = {
      delta: sum,
      timer: setTimeout(() => {
        const due = pending.current[id]?.delta ?? 0;
        delete pending.current[id];
        if (due !== 0) void send(id, due, {}, "");
      }, 350),
    };
  }

  async function add(row: NumberRow, form: FormData) {
    const amount = Number(form.get("amount"));
    if (!Number.isFinite(amount) || amount === 0) { setError("Enter an amount."); return; }
    const dims = Object.fromEntries(row.dimensions.map((d) => [d.key, String(form.get(`dim_${d.key}`) ?? "")]));
    if (Object.values(dims).some((x) => !x)) { setError("Choose an option for each breakdown."); return; }
    setError(null);
    setBusy(true);
    setTotals((t) => ({ ...t, [row.id]: (t[row.id] ?? 0) + amount }));
    const ok = await send(row.id, amount, dims, String(form.get("note") ?? ""));
    if (ok) {
      setSplits((s) => {
        const next = { ...(s[row.id] ?? {}) };
        for (const [k, val] of Object.entries(dims)) next[`${k}=${val}`] = (next[`${k}=${val}`] ?? 0) + amount;
        return { ...s, [row.id]: next };
      });
      setOpen(null);
    }
    setBusy(false);
  }

  return (
    <div className="glass min-w-0 !rounded-[26px] px-[22px] pt-4 pb-2">
      <h2 className="mt-0 mb-1 text-lg font-semibold">Your numbers today</h2>
      {error ? <div className="notice notice-bad my-2" role="alert">{error}</div> : null}
      {rows.map((r) => {
        const quick = r.kind === "number" && !r.dimensions.length;
        const total = totals[r.id] ?? 0;
        return (
          <div key={r.id} className="border-b border-line py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-[1_1_8rem]">
                <div className="text-base font-medium break-words">{r.name}</div>
                {r.target ? <div className="text-[13px] text-ink-2">Target {formatValue(r.kind, r.target)}</div> : null}
              </div>
              <div className="ml-auto flex flex-none items-center gap-3">
              {quick ? (
                <button type="button" onClick={() => step(r.id, -1)} disabled={total <= 0} aria-label={`One fewer ${r.name}`}
                  className="btn btn-secondary !h-11 !min-h-11 !w-11 !p-0 text-xl disabled:opacity-40">−</button>
              ) : null}
              <div className="min-w-[52px] flex-none text-center text-[22px] font-semibold tabular-nums" aria-live="polite" aria-label={`${r.name}: ${formatValue(r.kind, total)}`}>
                {formatValue(r.kind, total)}
              </div>
              {quick ? (
                <button type="button" onClick={() => step(r.id, 1)} aria-label={`One more ${r.name}`}
                  className="btn btn-primary !h-11 !min-h-11 !w-11 !p-0 text-xl">+</button>
              ) : null}
              <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}
                className="btn btn-secondary btn-sm flex-none">{open === r.id ? "Close" : quick ? "More" : "Add"}</button>
              </div>
            </div>

            {r.dimensions.length && Object.keys(splits[r.id] ?? {}).length ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {r.dimensions.flatMap((d) => d.options.filter((o) => splits[r.id]?.[`${d.key}=${o}`]).map((o) => (
                  <span key={`${d.key}=${o}`} className="chip">{o}: {formatValue(r.kind, splits[r.id][`${d.key}=${o}`])}</span>
                )))}
              </div>
            ) : null}

            {open === r.id ? (
              <form action={(form) => add(r, form)} className="tile mt-3 flex flex-wrap items-end gap-3 p-3.5">
                {r.dimensions.map((d) => (
                  <div key={d.key} className="min-w-0 flex-[1_1_140px]">
                    <label htmlFor={`${r.id}-${d.key}`} className="label">{d.label}</label>
                    <select id={`${r.id}-${d.key}`} name={`dim_${d.key}`} required defaultValue="" className="field">
                      <option value="" disabled>Choose</option>
                      {d.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                ))}
                <div className="min-w-0 flex-[1_1_110px]">
                  <label htmlFor={`${r.id}-amount`} className="label">{r.kind === "duration" ? "Minutes" : "Amount"}</label>
                  <input id={`${r.id}-amount`} name="amount" type="number" inputMode="decimal" step="any" required defaultValue={r.kind === "number" ? 1 : ""} className="field" />
                </div>
                <div className="min-w-0 flex-[2_1_180px]">
                  <label htmlFor={`${r.id}-note`} className="label">Note (optional)</label>
                  <input id={`${r.id}-note`} name="note" maxLength={200} className="field" />
                </div>
                <button className="btn btn-primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
              </form>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
