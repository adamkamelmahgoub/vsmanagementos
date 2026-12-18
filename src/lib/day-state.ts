/**
 * What one agent's day looks like on the Hours grid. Flags are worked out
 * here from the recorded shifts; nothing is stored and nothing is filled in.
 */
export type DayShift = {
  worked_seconds: number;
  clock_out: string | null;
  missed_clock_out: boolean;
};

export type DayKind =
  | "ok"        // has hours, within the limit
  | "over"      // more than the daily limit (a flag only; the clock is never stopped)
  | "working"   // clocked in right now
  | "missed"    // never clocked out: zero hours until someone enters the real times
  | "not_in"    // today, the shift has started, not clocked in
  | "missing"   // a past scheduled day with nothing recorded
  | "absent"    // marked absent
  | "off"       // not a scheduled day, nothing recorded
  | "upcoming"; // today before the shift starts, or a future day

export type DayState = { kind: DayKind; seconds: number };

export function dayState(input: {
  date: string;
  today: string;
  shifts: DayShift[];
  absent: boolean;
  scheduled: boolean;
  limitHours: number;
  /** For today only: has the agent's shift start time passed? */
  shiftStarted: boolean;
}): DayState {
  const { date, today, shifts, absent, scheduled, limitHours, shiftStarted } = input;
  const seconds = shifts.reduce((sum, s) => sum + Number(s.worked_seconds), 0);

  if (shifts.some((s) => s.missed_clock_out)) return { kind: "missed", seconds };
  if (shifts.some((s) => s.clock_out === null)) return { kind: "working", seconds };
  if (shifts.length) return { kind: seconds > limitHours * 3600 ? "over" : "ok", seconds };
  if (absent) return { kind: "absent", seconds: 0 };
  if (date > today) return { kind: "upcoming", seconds: 0 };
  if (!scheduled) return { kind: "off", seconds: 0 };
  if (date === today) return { kind: shiftStarted ? "not_in" : "upcoming", seconds: 0 };
  return { kind: "missing", seconds: 0 };
}

export const DAY_LABEL: Record<DayKind, string> = {
  ok: "OK",
  over: "Over limit",
  working: "Working",
  missed: "No clock-out",
  not_in: "Not in",
  missing: "Missing",
  absent: "Absent",
  off: "",
  upcoming: "",
};

/** The one status shown for a whole row: the most urgent thing in it. */
const ORDER: DayKind[] = ["missed", "not_in", "missing", "over", "absent", "working", "ok", "upcoming", "off"];
export function worst(kinds: DayKind[]): DayKind {
  return ORDER.find((k) => kinds.includes(k)) ?? "ok";
}
