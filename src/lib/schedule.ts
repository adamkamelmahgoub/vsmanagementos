import { isoWeekday } from "@/lib/pay-period";

/** The one rule for which shift an agent has on a day. Every screen asks here. */
export type ShiftChange = { off: boolean; start: string | null; end: string | null; note: string | null };
export type Plan = {
  shiftStart: string | null;
  shiftEnd: string | null;
  shiftDays: number[];
  /** One-day changes by date: extra shifts, other times, or a shift taken away. */
  changes: Record<string, ShiftChange>;
};
export type PlannedShift = { start: string | null; end: string | null; kind: "usual" | "changed" | "extra"; note: string | null };

/** The shift on a date, or null when there is none that day. */
export function shiftOn(agent: Plan, date: string): PlannedShift | null {
  const usual = agent.shiftDays.includes(isoWeekday(date));
  const change = agent.changes[date];
  if (change) return change.off ? null : { start: change.start, end: change.end, kind: usual ? "changed" : "extra", note: change.note };
  return usual ? { start: agent.shiftStart, end: agent.shiftEnd, kind: "usual", note: null } : null;
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Length in seconds, past midnight too, or null when a time is not set. */
export function shiftSeconds(shift: { start: string | null; end: string | null }): number | null {
  if (!shift.start || !shift.end) return null;
  const length = minutes(shift.end) - minutes(shift.start);
  return (length > 0 ? length : length + 24 * 60) * 60;
}

/** "13:30 to 22:00" */
export const timesText = (shift: { start: string | null; end: string | null }) =>
  shift.start || shift.end ? `${shift.start ?? "?"} to ${shift.end ?? "?"}` : "Times not set";
