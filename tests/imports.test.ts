import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, createTestDb } from "./db";
import { parseDate, parseTime, zonedToUtc } from "../scripts/lib.mjs";

describe("reading the hours log", () => {
  it("understands the ways Excel writes dates", () => {
    expect(parseDate("2026-12-01")).toBe("2026-12-01");
    expect(parseDate("01/12/2026")).toBe("2026-12-01");
    expect(parseDate("12/01/2026", true)).toBe("2026-12-01");
    expect(parseDate("1-Dec-2026")).toBe("2026-12-01");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });
  it("understands the ways Excel writes times", () => {
    expect(parseTime("9:00")).toBe("09:00");
    expect(parseTime("9:00 PM")).toBe("21:00");
    expect(parseTime("12:15 am")).toBe("00:15");
    expect(parseTime("21:00:00")).toBe("21:00");
    expect(parseTime("0.75")).toBe("18:00");
    expect(parseTime("25:00")).toBeNull();
    expect(parseTime("13:00 PM")).toBeNull();
  });
  it("turns company time into the real moment, in winter and summer", () => {
    expect(zonedToUtc("2026-12-01", "22:30", "Africa/Cairo").toISOString()).toBe("2026-12-01T20:30:00.000Z");
    expect(zonedToUtc("2026-07-01", "22:30", "Africa/Cairo").toISOString()).toBe("2026-07-01T19:30:00.000Z");
    expect(zonedToUtc("2026-01-15", "09:00", "America/New_York").toISOString()).toBe("2026-01-15T14:00:00.000Z");
  });
});

describe("imported rows", () => {
  let db: PGlite;
  let agent: string;
  let other: string;
  beforeAll(async () => {
    db = await createTestDb();
    await addUser(db, "owner@test.dev", "owner");
    agent = await addUser(db, "a@test.dev", "agent");
    other = await addUser(db, "b@test.dev", "agent");
  });

  it("are added once, however many times the import runs", async () => {
    const ref = "hours:a@test.dev:2026-11-02:14:00";
    // What the script does for each row: look for it, add it only when it is not there.
    const run = async () => {
      const had = await db.query("select 1 from public.shifts where import_ref = $1", [ref]);
      if (had.rows.length) return;
      await db.query(
        `insert into public.shifts (agent_id, business_date, clock_in, clock_out, source, import_ref)
         values ($1, '2026-11-02', '2026-11-02 12:00+00', '2026-11-02 20:00+00', 'manual', $2)`, [agent, ref]);
    };
    await run();
    await run();
    const { rows } = await db.query<{ n: number }>("select count(*)::int n from public.shifts where import_ref is not null");
    expect(rows[0].n).toBe(1);
    // And the database itself refuses a second copy.
    await expect(db.query(
      `insert into public.shifts (agent_id, business_date, clock_in, clock_out, source, import_ref)
       values ($1, '2026-11-03', '2026-11-03 12:00+00', '2026-11-03 20:00+00', 'manual', $2)`, [agent, ref])).rejects.toThrow(/duplicate key/);
  });
  it("count towards the agent's hours like any other shift", async () => {
    const rows = await as(db, agent, (q) => q<{ worked_seconds: number }>("select worked_seconds from public.shift_hours where business_date = '2026-11-02'"));
    expect(Number(rows[0].worked_seconds)).toBe(8 * 3600);
  });
  it("stay private: another agent cannot see them and nobody signed out can", async () => {
    expect(await as(db, other, (q) => q("select id from public.shifts"))).toEqual([]);
    await expect(as(db, null, (q) => q("select id from public.shifts"))).rejects.toThrow();
  });
  it("cannot have their source mark changed by a signed-in user", async () => {
    await expect(as(db, agent, (q) => q("update public.shifts set import_ref = 'x'"))).rejects.toThrow(/permission denied/);
  });
});
