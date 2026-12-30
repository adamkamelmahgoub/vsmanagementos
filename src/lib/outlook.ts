import { addDays } from "@/lib/pay-period";
import { shiftOn, shiftSeconds, type Plan } from "@/lib/schedule";

/** What an agent is likely to be paid for a cycle that is still running. Pure math, no database. */
type Who = Plan & { status: string };
type Worked = { business_date: string; clock_out: string | null; worked_seconds: number };

/**
 * A normal day for this agent, in seconds: the length of their shift when its times are set,
 * otherwise the average of the finished days they worked. null when there is nothing to go on.
 */
export function usualDay(agent: Who, shifts: Worked[], today: string): number | null {
  const set = shiftSeconds({ start: agent.shiftStart, end: agent.shiftEnd });
  if (set !== null) return set;
  const byDay = new Map<string, number>();
  for (const s of shifts) {
    if (s.business_date < today && s.worked_seconds > 0) byDay.set(s.business_date, (byDay.get(s.business_date) ?? 0) + s.worked_seconds);
  }
  if (!byDay.size) return null;
  return [...byDay.values()].reduce((a, b) => a + b, 0) / byDay.size;
}

/**
 * Time still to be worked from today to the end of the cycle: every planned shift, extra ones
 * included, on days not marked absent. null when a shift's length cannot be known.
 */
export function timeLeft(input: {
  agent: Who; shifts: Worked[]; usual: number | null; today: string; end: string; isOff: (date: string) => boolean;
}): number | null {
  const { agent, shifts, usual, today, end, isOff } = input;
  if (agent.status !== "active") return 0;
  let left = 0;
  for (let d = today; d <= end; d = addDays(d, 1)) {
    const planned = shiftOn(agent, d);
    if (!planned || isOff(d)) continue;
    const day = shifts.filter((s) => s.business_date === d);
    if (day.length && day.every((s) => s.clock_out !== null)) continue; // already finished that day
    const length = shiftSeconds(planned) ?? usual;
    if (length === null) return null;
    left += Math.max(0, length - day.reduce((t, s) => t + s.worked_seconds, 0));
  }
  return left;
}
