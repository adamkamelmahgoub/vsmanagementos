import { describe, expect, it } from "vitest";
import { checkFormula, evaluate, formulaKeys } from "@/lib/formula";
import { breakdown, formatValue, health, metricValues, progress, toMetric, type Entry } from "@/lib/metric-math";
import { pageStart, pageSummary, parsePage, rangeOf, weekShare } from "@/lib/client-page";
import { invoicePdf } from "@/lib/pdf";

describe("formulas", () => {
  it("follows the usual order of sums", () => {
    expect(evaluate("2 + 3 * 4", {})).toBe(14);
    expect(evaluate("(2 + 3) * 4", {})).toBe(20);
    expect(evaluate("-a + 10", { a: 4 })).toBe(6);
    expect(evaluate("booked / calls * 100", { booked: 5, calls: 20 })).toBe(25);
  });
  it("cannot say when an input is missing or it divides by zero", () => {
    expect(evaluate("booked / calls", { booked: 5, calls: 0 })).toBeNull();
    expect(evaluate("booked / calls", { booked: 5 })).toBeNull();
    expect(evaluate("2 +", {})).toBeNull();
    expect(evaluate("2 3", {})).toBeNull();
  });
  it("never runs code", () => {
    expect(evaluate("process.exit(1)", {})).toBeNull();
    expect(evaluate("a; b", { a: 1, b: 2 })).toBeNull();
  });
  it("lists the short names it uses", () => {
    expect(formulaKeys("Booked / calls + booked")).toEqual(["booked", "calls"]);
  });
  it("explains a bad formula in plain words", () => {
    expect(checkFormula("booked / calls", ["booked", "calls"])).toBeNull();
    expect(checkFormula("booked / dials", ["booked", "calls"])).toMatch(/"dials"/);
    expect(checkFormula("booked + * calls", ["booked", "calls"])).toMatch(/not complete/);
    expect(checkFormula("", ["booked"])).toMatch(/Write the formula/);
  });
});

const metric = (over: Record<string, unknown>) =>
  toMetric({ scope: "client", client_id: "c1", kind: "number", fill: "agent", show_client: true, ...over });

describe("metric maths", () => {
  const calls = metric({ id: "m1", key: "calls", name: "Calls", target_week: 100 });
  const booked = metric({ id: "m2", key: "booked", name: "Booked", dimensions: [{ key: "source", label: "Source", options: ["Web", "Phone"] }] });
  const rate = metric({ id: "m3", key: "rate", name: "Booking rate", kind: "percent", fill: "calculated", formula: "booked / calls * 100" });
  const other = metric({ id: "m4", key: "calls", name: "Calls", client_id: "c2" });
  const entries: Entry[] = [
    { metric_id: "m1", date: "2026-12-14", dims: {}, value: 30 },
    { metric_id: "m1", date: "2026-12-15", dims: {}, value: 10 },
    { metric_id: "m2", date: "2026-12-15", dims: { source: "Phone" }, value: 6 },
    { metric_id: "m2", date: "2026-12-15", dims: { source: "Web" }, value: 3 },
    { metric_id: "m2", date: "2026-12-15", dims: {}, value: 1 },
    { metric_id: "m4", date: "2026-12-15", dims: {}, value: 999 },
  ];

  it("sums entries and works out calculated metrics inside their own set", () => {
    const v = metricValues([calls, booked, rate, other], entries);
    expect(v.get("m1")).toBe(40);
    expect(v.get("m2")).toBe(10);
    expect(v.get("m3")).toBe(25);
  });
  it("shows a dash rather than a wrong number when there is nothing to divide by", () => {
    const v = metricValues([calls, booked, rate], []);
    expect(v.get("m3")).toBeNull();
    expect(formatValue("percent", v.get("m3"))).toBe("–");
  });
  it("splits a metric by a breakdown in the order the options were set", () => {
    expect(breakdown(booked, booked.dimensions[0], entries)).toEqual([
      { option: "Web", value: 3 }, { option: "Phone", value: 6 }, { option: "Not set", value: 1 },
    ]);
  });
  it("formats each kind", () => {
    expect(formatValue("percent", 33.333)).toBe("33.3%");
    expect(formatValue("duration", 135)).toBe("2h 15m");
    expect(formatValue("duration", 45)).toBe("45m");
    expect(formatValue("money", 1234.5)).toBe("1,234.5");
    expect(formatValue("number", 1200)).toBe("1,200");
  });
  it("caps progress and needs a target", () => {
    expect(progress(150, 100)).toBe(1);
    expect(progress(25, 100)).toBe(0.25);
    expect(progress(25, null)).toBeNull();
  });
  it("rates health against the pace of the week", () => {
    const at = (n: number, share: number) => health([calls], new Map([["m1", n]]), share).label;
    expect(at(60, 0.6)).toBe("On track");
    expect(at(40, 0.6)).toBe("Behind");
    expect(at(20, 0.6)).toBe("At risk");
    expect(health([booked], new Map([["m2", 5]]), 0.6).label).toBe("No targets yet");
  });
});

describe("client page", () => {
  it("works out today, this week (from Monday) and this month", () => {
    expect(rangeOf("today", "2026-12-17")).toEqual(["2026-12-17", "2026-12-17"]);
    expect(rangeOf("week", "2026-12-17")).toEqual(["2026-12-14", "2026-12-17"]);
    expect(rangeOf("month", "2026-12-17")).toEqual(["2026-12-01", "2026-12-17"]);
    expect(pageStart("2026-12-02")).toBe("2026-11-30");
    expect(pageStart("2026-12-17")).toBe("2026-12-01");
  });
  it("counts how much of the working week has gone", () => {
    expect(weekShare("2026-12-16", [1, 2, 3, 4, 5])).toBe(0.6);
    expect(weekShare("2026-12-19", [1, 2, 3, 4, 5])).toBe(1);
  });
  it("shows only shared metrics, and still uses hidden ones inside formulas", () => {
    const page = parsePage({
      client: "Acme", today: "2026-12-17", timezone: "Africa/Cairo",
      metrics: [
        { id: "a", key: "calls", name: "Calls", kind: "number", fill: "agent", shared: false },
        { id: "b", key: "booked", name: "Booked", kind: "number", fill: "agent", shared: true },
        { id: "c", key: "rate", name: "Rate", kind: "percent", fill: "calculated", formula: "booked / calls * 100", shared: true },
      ],
      entries: [
        { metric_id: "a", date: "2026-12-17", dims: {}, value: 10 },
        { metric_id: "b", date: "2026-12-17", dims: {}, value: 2 },
        { metric_id: "b", date: "2026-12-03", dims: {}, value: 4 },
      ],
      live: [],
    })!;
    const rows = pageSummary(page);
    expect(rows.map((r) => r.metric.name)).toEqual(["Booked", "Rate"]);
    expect(rows[0]).toMatchObject({ today: 2, week: 2, month: 6 });
    expect(rows[1].today).toBe(20);
  });
  it("rejects anything that is not a page", () => {
    expect(parsePage(null)).toBeNull();
    expect(parsePage({ nope: true })).toBeNull();
  });
});

describe("invoice PDF", () => {
  it("builds a real PDF file", () => {
    const bytes = invoicePdf({
      company: "Victory Sync LLC", fromEmail: "info@victorysync.com", number: "VS-1001", clientName: "Example Client",
      contactName: null, issuedOn: "2026-12-18", dueOn: "2027-01-01", period: "1 Dec to 14 Dec 2026",
      lines: [{ description: "Agent hours", hours: 80, rate: 12, amount: 960 }, { description: "Setup (été)", hours: null, rate: null, amount: 100 }],
      total: 1060, notes: "Thank you.",
    });
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.startsWith("%PDF-1.")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("VS-1001");
    // The cross-reference table must point at real objects, or readers refuse the file.
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
  });
});
