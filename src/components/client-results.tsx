import Link from "next/link";
import { Progress } from "@/components/ui";
import { RANGE_LABEL, rangeOf, within, type ClientPage, type RangeKey } from "@/lib/client-page";
import { breakdown, formatValue, metricValues, progress } from "@/lib/metric-math";
import { addDays } from "@/lib/pay-period";
import { clockTime, dayLabel } from "@/lib/time";

const TARGET = { today: "target_day", week: "target_week", month: "target_month" } as const;

/** One client's shared results. Used by the signed-in client page and the public no-login page. */
export function ClientResults({ page, range, base }: { page: ClientPage; range: RangeKey; base: string }) {
  const [from, to] = rangeOf(range, page.today);
  const entries = within(page.entries, from, to);
  const values = metricValues(page.metrics, entries);
  const shared = page.metrics.filter((m) => m.show_client);
  const [weekFrom] = rangeOf("week", page.today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekFrom, i)).filter((d) => d <= page.today);
  const splits = shared.flatMap((m) => m.dimensions.map((dim) => ({ m, dim, rows: breakdown(m, dim, entries) }))).filter((s) => s.rows.length);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 px-1.5 pt-2">
        <div className="min-w-0">
          <div className="text-sm font-medium text-ink-3">Results from your {page.company} team</div>
          <h1 className="mt-1 mb-0 text-[30px] font-bold tracking-[-0.03em] break-words md:text-[38px]">{page.client}</h1>
        </div>
        <nav aria-label="Period" className="glass flex gap-0.5 !rounded-full p-1.5">
          {(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => (
            <Link
              key={k} href={k === "today" ? base : `${base}?range=${k}`} aria-current={k === range ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-full px-4 text-[15px] font-semibold whitespace-nowrap no-underline ${k === range ? "bg-ink text-white hover:text-white" : "text-ink-3 hover:text-ink-3"}`}
            >
              {RANGE_LABEL[k]}
            </Link>
          ))}
        </nav>
      </div>

      {shared.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-[18px]">
          {shared.map((m) => {
            const v = values.get(m.id);
            const target = m[TARGET[range]];
            const p = progress(v, target);
            return (
              <div key={m.id} className="glass min-w-0 p-[22px]">
                <div className="text-sm text-ink-2 break-words">{m.name}</div>
                <div className="mt-1 text-[34px] leading-tight font-bold tracking-[-0.03em]">{formatValue(m.kind, v)}</div>
                {target ? (
                  <>
                    <div className="mt-1 mb-2.5 text-[13px] text-ink-2">of {formatValue(m.kind, target)} target</div>
                    <Progress share={p ?? 0} label={`${m.name} against target`} />
                  </>
                ) : <div className="mt-1 text-[13px] text-ink-2">{RANGE_LABEL[range]}</div>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="glass p-[22px] text-[15px] text-ink-2">Results will show here as soon as your team starts logging them.</div>
      )}

      <div className="flex flex-wrap items-start gap-[18px]">
        {splits.length ? (
          <div className="flex min-w-0 flex-[2_1_340px] flex-col gap-[18px]">
            {splits.map(({ m, dim, rows }) => (
              <section key={`${m.id}-${dim.key}`} className="glass min-w-0 px-[22px] pt-[18px] pb-2">
                <h2 className="mt-0 mb-1 text-lg font-semibold break-words">{m.name} by {dim.label.toLowerCase()}</h2>
                {rows.map((r) => (
                  <div key={r.option} className="row !py-3 text-[15px]">
                    <span className="min-w-0 flex-1 break-words text-ink-2">{r.option}</span>
                    <span className="font-semibold tabular-nums">{formatValue(m.kind, r.value)}</span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-[18px]">
          <section className="glass min-w-0 px-[22px] pt-[18px] pb-2">
            <h2 className="mt-0 mb-1 text-lg font-semibold">Live now</h2>
            {page.live.map((p, i) => (
              <div key={i} className="row !py-3 text-[15px]">
                <span className={`status ${p.on_break ? "status-warn" : "status-ok"} min-w-0 flex-1 !text-[15px] !text-ink`}>{p.name}</span>
                <span className="text-ink-2">{p.on_break ? "On a break" : `Since ${clockTime(p.since, page.timezone)}`}</span>
              </div>
            ))}
            {!page.live.length ? <div className="py-3 text-[15px] text-ink-2">Nobody is on shift right now.</div> : null}
          </section>

          {shared.length ? (
            <section className="glass min-w-0 px-[22px] pt-[18px] pb-2">
              <h2 className="mt-0 mb-1 text-lg font-semibold">This week, day by day</h2>
              {[...days].reverse().map((d) => {
                const dv = metricValues(page.metrics, within(page.entries, d, d));
                return (
                  <div key={d} className="row !flex-nowrap !items-start justify-between !py-3 text-[15px]">
                    <span className="flex-none font-semibold">{d === page.today ? "Today" : dayLabel(d)}</span>
                    <span className="min-w-0 text-right text-ink-2 break-words">
                      {shared.slice(0, 4).map((m) => `${formatValue(m.kind, dv.get(m.id))} ${m.name.toLowerCase()}`).join(" / ")}
                    </span>
                  </div>
                );
              })}
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

export const asRange = (v: unknown): RangeKey => (v === "week" || v === "month" ? v : "today");
