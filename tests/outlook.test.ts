import { describe, expect, it } from "vitest";
import { shiftOn, shiftSeconds, type ShiftChange } from "@/lib/schedule";
import { timeLeft, usualDay } from "@/lib/outlook";

const H = 3600;
const agent = { status: "active", shiftStart: null as string | null, shiftEnd: null as string | null, shiftDays: [1, 2, 3, 4, 5], changes: {} as Record<string, ShiftChange> };
const shift = (d: string, h: number, open = false) => ({ business_date: d, clock_out: open ? null : `${d}T20:00:00Z`, worked_seconds: h * H });
const off = (...days: string[]) => (d: string) => days.includes(d);

describe("a usual day", () => {
  it("is the shift length when times are set, past midnight too", () => {
    expect(usualDay({ ...agent, shiftStart: "09:00", shiftEnd: "17:00" }, [], "2026-12-31")).toBe(8 * H);
    expect(usualDay({ ...agent, shiftStart: "17:00", shiftEnd: "01:30" }, [], "2026-12-31")).toBe(8.5 * H);
  });
  it("is otherwise the average finished day, counting split shifts as one day", () => {
    const s = [shift("2026-12-28", 3), shift("2026-12-28", 3), shift("2026-12-29", 4), shift("2026-12-31", 1, true)];
    expect(usualDay(agent, s, "2026-12-31")).toBe(5 * H);
  });
  it("is unknown with nothing to go on", () => expect(usualDay(agent, [], "2026-12-31")).toBeNull());
});

describe("time left in the cycle", () => {
  const base = { agent, usual: 5 * H, today: "2026-12-31", end: "2027-01-11" };
  it("counts shift days that are not marked off", () => {
    // 31 Dec and 1 Jan are off, leaving 4 to 8 and 11 January.
    expect(timeLeft({ ...base, shifts: [], isOff: off("2026-12-31", "2027-01-01") })).toBe(30 * H);
  });
  it("counts only the rest of a day in progress, and nothing once they clocked out", () => {
    const rest = 7 * 5 * H; // 1 January, 4 to 8 and 11 January
    expect(timeLeft({ ...base, shifts: [shift("2026-12-31", 2, true)], isOff: off() })).toBe(rest + 3 * H);
    expect(timeLeft({ ...base, shifts: [shift("2026-12-31", 7, true)], isOff: off() })).toBe(rest);
    expect(timeLeft({ ...base, shifts: [shift("2026-12-31", 2)], isOff: off() })).toBe(rest);
  });
  it("adds extra shifts, uses changed times and leaves out shifts taken away", () => {
    const changes = {
      "2027-01-02": { off: false, start: "10:00", end: "13:00", note: null }, // a Saturday
      "2027-01-04": { off: false, start: "22:00", end: "02:00", note: null }, // 4 h instead of 5
      "2027-01-05": { off: true, start: null, end: null, note: null },
    };
    expect(timeLeft({ ...base, agent: { ...agent, changes }, shifts: [], isOff: off("2026-12-31", "2027-01-01") })).toBe((30 + 3 - 1 - 5) * H);
  });
  it("cannot be known when a shift has no length", () => {
    expect(timeLeft({ ...base, usual: null, shifts: [], isOff: off() })).toBeNull();
  });
  it("is nothing for a login that is off", () => {
    expect(timeLeft({ ...base, agent: { ...agent, status: "paused" }, shifts: [], isOff: off() })).toBe(0);
  });
});

describe("the shift on a day", () => {
  const a = { ...agent, shiftStart: "09:00", shiftEnd: "17:00", changes: {
    "2027-01-02": { off: false, start: "10:00", end: "13:00", note: "Cover" }, "2027-01-04": { off: true, start: null, end: null, note: null },
    "2027-01-05": { off: false, start: "12:00", end: "20:00", note: null } } };
  it("is the usual one, an extra one, a changed one or none", () => {
    expect(shiftOn(a, "2027-01-06")).toMatchObject({ kind: "usual", start: "09:00" });
    expect(shiftOn(a, "2027-01-02")).toMatchObject({ kind: "extra", note: "Cover" });
    expect(shiftOn(a, "2027-01-05")).toMatchObject({ kind: "changed", start: "12:00" });
    expect(shiftOn(a, "2027-01-04")).toBeNull();
    expect(shiftOn(a, "2027-01-03")).toBeNull();
    expect(shiftSeconds({ start: "22:00", end: "02:00" })).toBe(4 * H);
  });
});
