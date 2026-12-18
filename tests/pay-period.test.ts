import { describe, expect, it } from "vitest";
import { addDays, businessDate, isoWeekday, periodByIndex, periodFor, workdayNumber } from "../src/lib/pay-period";

describe("pay periods", () => {
  it("the first period runs 15 to 28 December 2026 with 10 workdays", () => {
    const p = periodFor("2026-12-15");
    expect(p).toMatchObject({ index: 0, start: "2026-12-15", end: "2026-12-28" });
    expect(p.workdays).toEqual([
      "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18",
      "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25",
      "2026-12-28",
    ]);
  });

  it("every day of a period maps to that period, including weekends", () => {
    for (let i = 0; i < 14; i++) expect(periodFor(addDays("2026-12-15", i)).index).toBe(0);
    expect(periodFor("2026-12-29")).toMatchObject({ index: 1, start: "2026-12-29", end: "2027-01-11" });
  });

  it("repeats every 14 days with 10 workdays, across year ends and leap days", () => {
    for (let i = 0; i < 80; i++) {
      const p = periodByIndex(i);
      expect(p.workdays).toHaveLength(10);
      expect(p.start).toBe(addDays("2026-12-15", i * 14));
      expect(periodByIndex(i + 1).start).toBe(addDays(p.end, 1));
    }
    expect(periodFor("2028-02-29").workdays).toContain("2028-02-29");
  });

  it("handles dates before the first period", () => {
    expect(periodFor("2026-12-14")).toMatchObject({ index: -1, start: "2026-12-01", end: "2026-12-14" });
  });

  it("counts the workday within the period", () => {
    expect(workdayNumber("2026-12-18")).toEqual({ day: 4, of: 10 });
    expect(workdayNumber("2026-12-19")).toEqual({ day: null, of: 10 });
    expect(workdayNumber("2026-12-28")).toEqual({ day: 10, of: 10 });
  });

  it("follows a changed rule", () => {
    const rule = { anchor: "2027-01-01", days: 7, workdays: [7, 1, 2, 3, 4] };
    const p = periodFor("2027-01-05", rule);
    expect(p).toMatchObject({ index: 0, start: "2027-01-01", end: "2027-01-07" });
    expect(p.workdays).toEqual(["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]);
  });

  it("knows weekdays and rejects bad dates", () => {
    expect(isoWeekday("2026-12-15")).toBe(2);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(() => periodFor("2026-02-30")).toThrow();
  });

  it("takes the business date from the company time zone, not UTC", () => {
    // 23:30 UTC on the 18th is already the 19th in Cairo and still the 18th in New York.
    const t = new Date("2026-12-18T23:30:00Z");
    expect(businessDate(t, "Africa/Cairo")).toBe("2026-12-19");
    expect(businessDate(t, "America/New_York")).toBe("2026-12-18");
  });
});
