import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, createTestDb } from "./db";

describe("shift approval and reports on approval", () => {
  let db: PGlite;
  let owner: string, manager: string, lead: string, a1: string, a2: string, client: string;
  let s1: string, s2: string, open: string;
  type Result = { client_id: string | null; business_date: string; waiting: number };
  const approve = (who: string, shift: string) =>
    as(db, who, async (q) => (await q<{ r: Result }>("select public.approve_shift($1) r", [shift]))[0].r);
  const shift = async (agent: string, day: string, from: string, to: string | null) =>
    (await db.query<{ id: string }>(
      `insert into public.shifts (agent_id, client_id, business_date, clock_in, clock_out, source)
       values ($1, $2, $3, $4, $5, 'manual') returning id`, [agent, client, day, `${day} ${from}+00`, to ? `${day} ${to}+00` : null])).rows[0].id;

  beforeAll(async () => {
    db = await createTestDb();
    owner = await addUser(db, "owner@test.dev", "owner");
    manager = await addUser(db, "manager@test.dev", "manager");
    lead = await addUser(db, "lead@test.dev", "team_lead");
    a1 = await addUser(db, "a1@test.dev", "agent");
    a2 = await addUser(db, "a2@test.dev", "agent");
    client = (await db.query<{ id: string }>("insert into public.clients (name) values ('Example Co') returning id")).rows[0].id;
    s1 = await shift(a1, "2026-11-03", "12:00", "20:00");
    s2 = await shift(a2, "2026-11-03", "12:00", "18:00");
    open = await shift(a1, "2026-11-04", "12:00", null);
  });

  it("is for managers only", async () => {
    await expect(approve(a1, s1)).rejects.toThrow(/Only a manager/);
    await expect(approve(lead, s1)).rejects.toThrow(/Only a manager/);
    await expect(as(db, null, (q) => q("select public.approve_shift($1)", [s1]))).rejects.toThrow();
  });
  it("cannot be done by writing to the shift directly", async () => {
    await expect(as(db, a1, (q) => q("update public.shifts set approved_at = now() where id = $1", [s1]))).rejects.toThrow(/permission denied/);
    await expect(as(db, manager, (q) => q("update public.shifts set approved_at = now() where id = $1", [s1]))).rejects.toThrow(/permission denied/);
  });
  it("refuses a shift that is still open", async () => {
    await expect(approve(manager, open)).rejects.toThrow(/still open/);
  });
  it("refuses a missed clock-out until the real times are entered", async () => {
    const missed = await shift(a2, "2026-11-05", "12:00", "12:00");
    await db.query("update public.shifts set missed_clock_out = true where id = $1", [missed]);
    await expect(approve(manager, missed)).rejects.toThrow(/missed clock-out/);
    await db.query("delete from public.shifts where id = $1", [missed]);
  });
  it("says the client's day is not complete while another shift waits", async () => {
    const r = await approve(manager, s1);
    expect(r).toMatchObject({ client_id: client, business_date: "2026-11-03", waiting: 1 });
  });
  it("says the day is complete when the last shift is approved, and records who approved", async () => {
    const r = await approve(owner, s2);
    expect(r.waiting).toBe(0);
    const { rows } = await db.query<{ approved_by: string }>("select approved_by from public.shifts where id = $1", [s2]);
    expect(rows[0].approved_by).toBe(owner);
  });
  it("can be repeated without changing anything", async () => {
    const before = (await db.query<{ approved_at: string }>("select approved_at from public.shifts where id = $1", [s1])).rows[0].approved_at;
    expect((await approve(manager, s1)).waiting).toBe(0);
    const after = (await db.query<{ approved_at: string }>("select approved_at from public.shifts where id = $1", [s1])).rows[0].approved_at;
    expect(String(after)).toBe(String(before));
  });
  it("is taken away again when the shift's times change", async () => {
    await db.query("update public.shifts set clock_out = '2026-11-03 19:00+00' where id = $1", [s1]);
    const { rows } = await db.query<{ approved_at: string | null }>("select approved_at from public.shift_hours where id = $1", [s1]);
    expect(rows[0].approved_at).toBeNull();
    expect((await approve(manager, s1)).waiting).toBe(0);
  });
  it("is written to the audit log", async () => {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int n from public.audit_log where table_name = 'shifts' and action = 'update' and actor_id = $1", [owner]);
    expect(rows[0].n).toBeGreaterThan(0);
  });
  it("lets a report be set to go out on approval, for client reports only", async () => {
    await as(db, owner, (q) => q(
      "insert into public.report_schedules (name, kind, client_id, recipients, send_on) values ('Daily', 'client_daily', $1, '{c@example.com}', 'approval')", [client]));
    await expect(as(db, owner, (q) => q(
      "insert into public.report_schedules (name, kind, recipients, send_on) values ('Mine', 'owner_summary', '{o@example.com}', 'approval')"))).rejects.toThrow();
  });
});
