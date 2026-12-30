import { addDays } from "@/lib/pay-period";
import { shiftOn, timesText, type Plan } from "@/lib/schedule";
import { dayLabel } from "@/lib/time";

/** The next seven days of one agent's shifts, today included. */
export function ComingShifts({ agent, today, absent }: { agent: Plan; today: string; absent: (date: string) => boolean }) {
  return (
    <div className="flex flex-col">
      {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => {
        const shift = absent(d) ? null : shiftOn(agent, d);
        const note = agent.changes[d]?.note;
        return (
          <div key={d} className="flex items-start justify-between gap-3 border-b border-line py-3 text-[15px] last:border-b-0">
            <span className="text-ink-2">{d === today ? "Today" : dayLabel(d)}</span>
            <span className="min-w-0 text-right break-words">
              <span className={shift ? "font-semibold" : "text-ink-2"}>{shift ? timesText(shift) : "Off"}</span>
              {shift && shift.kind !== "usual" ? <span className="block text-[13px] text-ink-2">{shift.kind === "extra" ? "Extra shift" : "Different times"}</span> : null}
              {note ? <span className="block text-[13px] text-ink-2">{note}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
