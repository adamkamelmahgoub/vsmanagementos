import { describe, expect, it } from "vitest";
import { dayState, worst } from "../src/lib/day-state";
import { clockTime, hoursText, rangeLabel, zonedToUtc } from "../src/lib/time";

describe("time zone conversion", () => {
  it("turns a Cairo wall-clock time into UTC", () => {
    expect(zonedToUtc("2026-12-18", "13:30", "Africa/Cairo").toISOString()).toBe("2026-12-18T11:30:00.000Z");
    expect(zonedToUtc("2026-12-18", "00:30", "Africa/Cairo").toISOString()).toBe("2026-12-17T22:30:00.000Z");
  });

  it("follows daylight saving time", () => {
    // Cairo is UTC+3 in summer.
    expect(zonedToUtc("2026-07-01", "13:30", "Africa/Cairo").toISOString()).toBe("2026-07-01T10:30:00.000Z");
    expect(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });

  it("round-trips with the display helper", () => {
    const at = zonedToUtc("2026-12-18", "21:35", "Africa/Cairo");
    expect(clockTime(at, "Africa/Cairo")).toBe("21:35");
  });

  it("formats hours and ranges", () => {
    expect(hoursText(22320)).toBe("6.2");
    expect(hoursText(8 * 3600)).toBe("8.0");
    expect(rangeLabel("2026-12-15", "2026-12-28")).toBe("15 to 28 Dec");
    expect(rangeLabel("2026-12-29", "2027-01-11")).toBe("29 Dec to 11 Jan");
  });
});

describe("day flags", () => {
  const base = { date: "2026-12-17", today: "2026-12-18", absent: false, scheduled: true, limitHours: 8, shiftStarted: true };
  const shift = (hours: number, over: Partial<{ clock_out: string | null; missed_clock_out: boolean }> = {}) =>
    ({ worked_seconds: hours * 3600, clock_out: "x", missed_clock_out: false, ...over });

  it("flags over the limit without capping the hours", () => {
    expect(dayState({ ...base, shifts: [shift(8)] })).toEqual({ kind: "ok", seconds: 28800 });
    expect(dayState({ ...base, shifts: [shift(8.5)] })).toEqual({ kind: "over", seconds: 30600 });
    expect(dayState({ ...base, limitHours: 4, shifts: [shift(3), shift(2)] }).kind).toBe("over");
  });

  it("flags a missing scheduled day, but not a day off or a future day", () => {
    expect(dayState({ ...base, shifts: [] }).kind).toBe("missing");
    expect(dayState({ ...base, shifts: [], scheduled: false }).kind).toBe("off");
    expect(dayState({ ...base, shifts: [], date: "2026-12-21" }).kind).toBe("upcoming");
    expect(dayState({ ...base, shifts: [], absent: true }).kind).toBe("absent");
  });

  it("flags not in only once today's shift has started", () => {
    expect(dayState({ ...base, date: "2026-12-18", shifts: [] }).kind).toBe("not_in");
    expect(dayState({ ...base, date: "2026-12-18", shifts: [], shiftStarted: false }).kind).toBe("upcoming");
  });

  it("shows working and missed clock-outs", () => {
    expect(dayState({ ...base, shifts: [shift(2, { clock_out: null })] }).kind).toBe("working");
    expect(dayState({ ...base, shifts: [shift(0, { missed_clock_out: true })] })).toEqual({ kind: "missed", seconds: 0 });
  });

  it("picks the most urgent status for a row", () => {
    expect(worst(["ok", "over", "ok"])).toBe("over");
    expect(worst(["ok", "missing", "over"])).toBe("missing");
    expect(worst(["ok", "off", "upcoming"])).toBe("ok");
  });
});
