import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, createTestDb } from "./db";

let db: PGlite;
let owner: string, manager: string, finance: string, lead: string, otherLead: string;
let agentA: string, agentB: string, viewer: string;
let clientId: string;

const sql = <R = Record<string, unknown>>(q: string, p?: unknown[]) => db.query<R>(q, p).then((r) => r.rows);

/** Inserts a finished shift directly (as the database owner), for set-up. */
async function addShift(agent: string, date: string, inAt: string, outAt: string | null) {
  const rows = await sql<{ id: string }>(
    "insert into public.shifts (agent_id, business_date, clock_in, clock_out) values ($1, $2, $3, $4) returning id",
    [agent, date, inAt, outAt]);
  return rows[0].id;
}

beforeAll(async () => {
  db = await createTestDb();
  owner = await addUser(db, "owner@test.dev", "owner");
  manager = await addUser(db, "manager@test.dev", "manager");
  finance = await addUser(db, "finance@test.dev", "finance");
  lead = await addUser(db, "lead@test.dev", "team_lead");
  otherLead = await addUser(db, "lead2@test.dev", "team_lead");
  agentA = await addUser(db, "a@test.dev", "agent");
  agentB = await addUser(db, "b@test.dev", "agent");
  viewer = await addUser(db, "client@test.dev", "client_viewer");

  clientId = (await sql<{ id: string }>("insert into public.clients (name) values ('Acme') returning id"))[0].id;
  await sql("update public.agents set team_lead_id = $1 where id = $2", [lead, agentA]);
  await sql("insert into public.agent_pay (agent_id, payout_method) values ($1, 'Bank'), ($2, 'Wallet')", [agentA, agentB]);
  await sql("insert into public.agent_rates (agent_id, effective_from, hourly_rate_egp) values ($1, '2026-01-01', 100), ($2, '2026-01-01', 120)", [agentA, agentB]);
  await sql("insert into public.agent_notes (agent_id, body, author_id) values ($1, 'Private note', $2)", [agentA, owner]);
  // A finished week in the past, for both agents.
  await addShift(agentA, "2026-11-02", "2026-11-02T12:00:00Z", "2026-11-02T20:00:00Z");
  await addShift(agentB, "2026-11-02", "2026-11-02T12:00:00Z", "2026-11-02T20:30:00Z");
}, 60_000);

describe("set-up", () => {
  it("every agent login gets an agent row automatically", async () => {
    const rows = await sql<{ id: string }>("select id from public.agents");
    expect(rows.map((r) => r.id).sort()).toEqual([agentA, agentB].sort());
  });
});

describe("anon key", () => {
  const tables = ["clients", "agents", "assignments", "agent_pay", "agent_notes", "shifts", "breaks",
    "absences", "time_corrections", "approved_weeks", "shift_hours"];
  it.each(tables)("cannot read %s", async (t) => {
    await expect(as(db, null, (q) => q(`select * from public.${t}`))).rejects.toThrow(/permission denied/);
  });
  it("cannot clock in", async () => {
    await expect(as(db, null, (q) => q("select public.clock_in()"))).rejects.toThrow(/permission denied/);
  });
});

describe("an agent sees only their own data", () => {
  it.each(["agents", "shifts", "shift_hours", "agent_pay", "time_corrections"])("%s", async (t) => {
    const col = t === "agents" ? "id" : "agent_id";
    const rows = await as(db, agentA, (q) => q<Record<string, string>>(`select ${col} as who from public.${t}`));
    expect(rows.every((r) => r.who === agentA)).toBe(true);
    const other = await as(db, agentA, (q) => q(`select * from public.${t} where ${col} = $1`, [agentB]));
    expect(other).toHaveLength(0);
  });

  it("cannot read another agent's pay rate, or management notes about themself", async () => {
    const pay = await as(db, agentA, (q) => q<{ hourly_rate_egp: string }>("select hourly_rate_egp from public.agent_rates"));
    expect(pay).toHaveLength(1);
    expect(Number(pay[0].hourly_rate_egp)).toBe(100);
    expect(await as(db, agentA, (q) => q("select * from public.agent_notes"))).toHaveLength(0);
  });

  it("cannot see another agent's profile", async () => {
    const rows = await as(db, agentA, (q) => q<{ id: string }>("select id from public.profiles"));
    expect(rows.map((r) => r.id)).toEqual([agentA]);
  });

  it("can never write time entries or pay directly", async () => {
    for (const stmt of [
      "insert into public.shifts (agent_id, business_date, clock_in) values ($1, '2026-11-03', now())",
      "update public.shifts set clock_out = now() where agent_id = $1",
      "delete from public.shifts where agent_id = $1",
      "update public.agent_pay set payout_method = 'x' where agent_id = $1 returning agent_id",
      "insert into public.absences (agent_id, business_date) values ($1, '2026-11-03')",
      "update public.agents set daily_limit_hours = 24 where id = $1 returning id",
    ]) {
      const run = as(db, agentA, (q) => q(stmt, [agentA]));
      if (stmt.includes("returning")) expect(await run).toHaveLength(0);
      else await expect(run).rejects.toThrow(/permission denied/);
    }
  });

  it("cannot correct their own day or approve a week", async () => {
    await expect(as(db, agentA, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T23:00:00Z', 0, 'more hours please')", [agentA],
    ))).rejects.toThrow(/cannot change this agent/);
    await expect(as(db, agentA, (q) => q("select public.approve_week('2026-11-02')"))).rejects.toThrow(/Only the owner or a manager/);
    await expect(as(db, agentA, (q) => q("select public.set_agent_login($1, true)", [agentA]))).rejects.toThrow(/cannot change this agent/);
  });
});

describe("client viewer", () => {
  it.each(["agents", "shifts", "shift_hours", "agent_pay", "agent_notes", "time_corrections", "assignments", "clients", "absences"])(
    "reads nothing from %s", async (t) => {
      expect(await as(db, viewer, (q) => q(`select * from public.${t}`))).toHaveLength(0);
    });
});

describe("team lead", () => {
  it("sees only their own agents' hours", async () => {
    const rows = await as(db, lead, (q) => q<{ agent_id: string }>("select agent_id from public.shifts"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.agent_id === agentA)).toBe(true);
    expect(await as(db, otherLead, (q) => q("select * from public.shifts"))).toHaveLength(0);
  });

  it("never sees pay, even for their own agents", async () => {
    expect(await as(db, lead, (q) => q("select * from public.agent_pay"))).toHaveLength(0);
  });

  it("cannot correct hours with the default view-only access", async () => {
    await expect(as(db, lead, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T19:00:00Z', 0, 'note')", [agentA],
    ))).rejects.toThrow(/cannot change this agent/);
  });

  it("given Hours edit, can correct their own agents but not others, and never approve", async () => {
    await as(db, owner, (q) => q("update public.user_permissions set can_edit = true where user_id = $1 and area = 'hours'", [lead]));
    await as(db, lead, (q) => q(
      "select public.save_day($1, '2026-11-03', '2026-11-03T12:00:00Z', '2026-11-03T19:00:00Z', 30, 'forgot to clock in')", [agentA]));
    await expect(as(db, lead, (q) => q(
      "select public.save_day($1, '2026-11-03', '2026-11-03T12:00:00Z', '2026-11-03T19:00:00Z', 0, 'note')", [agentB],
    ))).rejects.toThrow(/cannot change this agent/);
    await expect(as(db, lead, (q) => q("select public.approve_week('2026-11-02')"))).rejects.toThrow(/Only the owner or a manager/);
    await as(db, owner, (q) => q("update public.user_permissions set can_edit = false where user_id = $1 and area = 'hours'", [lead]));
  });
});

describe("manager and finance", () => {
  it("manager sees all agents and hours but not pay", async () => {
    expect((await as(db, manager, (q) => q("select * from public.agents"))).length).toBe(2);
    expect((await as(db, manager, (q) => q("select * from public.shifts"))).length).toBeGreaterThanOrEqual(2);
    expect(await as(db, manager, (q) => q("select * from public.agent_pay"))).toHaveLength(0);
    await expect(as(db, manager, (q) => q("update public.agent_pay set payout_method = 'x' returning agent_id")))
      .resolves.toHaveLength(0);
  });

  it("manager sees agent profiles without the Users screen, but not other staff", async () => {
    const rows = await as(db, manager, (q) => q<{ role: string }>("select role from public.profiles where id <> $1", [manager]));
    expect(rows.map((r) => r.role).sort()).toEqual(["agent", "agent", "team_lead", "team_lead"]);
  });

  it("finance sees and sets pay, and reads hours through Payroll", async () => {
    expect((await as(db, finance, (q) => q("select * from public.agent_pay"))).length).toBe(2);
    await as(db, finance, (q) => q("update public.agent_pay set payout_method = 'Bank transfer' where agent_id = $1", [agentA]));
    expect((await as(db, finance, (q) => q("select * from public.shifts"))).length).toBeGreaterThan(0);
    await expect(as(db, finance, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T19:00:00Z', 0, 'note')", [agentA],
    ))).rejects.toThrow(/cannot change this agent/);
  });

  it("manager can assign a client, add notes and turn an agent's login off and on", async () => {
    await as(db, manager, (q) => q("select public.set_agent_client($1, $2)", [agentA, clientId]));
    const mine = await as(db, agentA, (q) => q<{ name: string }>("select name from public.clients"));
    expect(mine.map((c) => c.name)).toEqual(["Acme"]);
    expect(await as(db, agentB, (q) => q("select * from public.clients"))).toHaveLength(0);

    await as(db, manager, (q) => q("insert into public.agent_notes (agent_id, body) values ($1, 'Great week')", [agentA]));
    const note = await sql<{ author_id: string }>("select author_id from public.agent_notes where body = 'Great week'");
    expect(note[0].author_id).toBe(manager);

    await as(db, manager, (q) => q("select public.set_agent_login($1, false)", [agentB]));
    expect((await sql<{ status: string }>("select status from public.profiles where id = $1", [agentB]))[0].status).toBe("paused");
    await expect(as(db, agentB, (q) => q("select public.clock_in()"))).rejects.toThrow(/Only agents clock in/);
    await as(db, manager, (q) => q("select public.set_agent_login($1, true)", [agentB]));
    // It only works on agents.
    await as(db, manager, (q) => q("select public.set_agent_login($1, false)", [finance]));
    expect((await sql<{ status: string }>("select status from public.profiles where id = $1", [finance]))[0].status).toBe("active");
  });
});

describe("the clock", () => {
  it("clocks in with server time, the business date and the assigned client", async () => {
    expect((await as(db, agentA, (q) => q<{ clock_in: string }>("select public.clock_in()")))[0].clock_in).toBe("ok");
    const rows = await sql<{ clock_in: Date; business_date: string; client_id: string; expected: string; drift: number }>(
      `select clock_in, business_date::text, client_id, app.business_date(now())::text as expected,
              abs(extract(epoch from now() - clock_in))::float as drift
       from public.shifts where agent_id = $1 and clock_out is null`, [agentA]);
    expect(rows).toHaveLength(1);
    expect(rows[0].drift).toBeLessThan(5);
    expect(rows[0].business_date).toBe(rows[0].expected);
    expect(rows[0].client_id).toBe(clientId);
  });

  it("allows only one open shift per agent", async () => {
    await expect(as(db, agentA, (q) => q("select public.clock_in()"))).rejects.toThrow(/already clocked in/);
    await expect(sql("insert into public.shifts (agent_id, business_date, clock_in) values ($1, current_date, now() + interval '1 second')", [agentA]))
      .rejects.toThrow();
  });

  it("tracks breaks by start and end, and they are unpaid", async () => {
    // Pretend the shift started 3 hours ago.
    await sql("update public.shifts set clock_in = now() - interval '3 hours' where agent_id = $1 and clock_out is null", [agentA]);
    await as(db, agentA, (q) => q("select public.break_start()"));
    await expect(as(db, agentA, (q) => q("select public.break_start()"))).rejects.toThrow(/already on a break/);
    const live = await as(db, agentA, (q) => q<{ on_break: boolean }>("select on_break from public.shift_hours where clock_out is null"));
    expect(live[0].on_break).toBe(true);
    // Pretend the break started 30 minutes ago.
    await sql("update public.breaks set started_at = now() - interval '30 minutes' where ended_at is null");
    await as(db, agentA, (q) => q("select public.break_end()"));
    await expect(as(db, agentA, (q) => q("select public.break_end()"))).rejects.toThrow(/not on a break/);

    expect((await as(db, agentA, (q) => q<{ clock_out: string }>("select public.clock_out()")))[0].clock_out).toBe("ok");
    const done = await as(db, agentA, (q) => q<{ worked_seconds: string; break_seconds: string }>(
      "select worked_seconds, break_seconds from public.shift_hours order by clock_in desc limit 1"));
    expect(Math.round(Number(done[0].break_seconds) / 60)).toBe(30);
    expect(Math.round(Number(done[0].worked_seconds) / 60)).toBe(150);
    await expect(as(db, agentA, (q) => q("select public.clock_out()"))).rejects.toThrow(/not clocked in/);
  });

  it("clocking out ends an open break", async () => {
    await as(db, agentB, (q) => q("select public.clock_in()"));
    await sql("update public.shifts set clock_in = now() - interval '2 hours' where agent_id = $1 and clock_out is null", [agentB]);
    await as(db, agentB, (q) => q("select public.break_start()"));
    await as(db, agentB, (q) => q("select public.clock_out()"));
    expect(await sql("select 1 from public.breaks where ended_at is null")).toHaveLength(0);
  });

  it("a missed clock-out is flagged with zero hours, never filled in, and does not block the next day", async () => {
    await sql("delete from public.shifts where agent_id = $1 and business_date >= current_date - 1", [agentB]);
    await sql("insert into public.shifts (agent_id, business_date, clock_in) values ($1, current_date - 1, now() - interval '20 hours')", [agentB]);
    expect((await as(db, agentB, (q) => q<{ clock_in: string }>("select public.clock_in()")))[0].clock_in).toBe("missed_previous");
    const rows = await sql<{ missed_clock_out: boolean; worked_seconds: string; open: boolean }>(
      "select missed_clock_out, worked_seconds, clock_out is null as open from public.shift_hours where agent_id = $1 and business_date >= current_date - 1 order by clock_in", [agentB]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ missed_clock_out: true, open: false });
    expect(Number(rows[0].worked_seconds)).toBe(0);
    expect(rows[1]).toMatchObject({ missed_clock_out: false, open: true });
    await as(db, agentB, (q) => q("select public.clock_out()"));
  });

  it("clocking out of a forgotten shift flags it instead of recording a 20 hour day", async () => {
    await sql("delete from public.shifts where agent_id = $1 and business_date >= current_date - 1", [agentB]);
    await sql("insert into public.shifts (agent_id, business_date, clock_in) values ($1, current_date - 1, now() - interval '20 hours')", [agentB]);
    expect((await as(db, agentB, (q) => q<{ clock_out: string }>("select public.clock_out()")))[0].clock_out).toBe("missed");
    const rows = await sql<{ missed_clock_out: boolean; worked_seconds: string }>(
      "select missed_clock_out, worked_seconds from public.shift_hours where agent_id = $1 and business_date = current_date - 1", [agentB]);
    expect(rows[0].missed_clock_out).toBe(true);
    expect(Number(rows[0].worked_seconds)).toBe(0);
    await sql("delete from public.shifts where agent_id = $1 and business_date >= current_date - 1", [agentB]);
  });
});

describe("business dates and midnight", () => {
  it("takes the date from the company time zone (Cairo), not UTC", async () => {
    const d = async (ts: string) => (await sql<{ d: string }>("select app.business_date($1::timestamptz)::text as d", [ts]))[0].d;
    expect(await d("2026-12-11T21:30:00Z")).toBe("2026-12-11"); // 23:30 in Cairo
    expect(await d("2026-12-11T22:30:00Z")).toBe("2026-12-12"); // 00:30 in Cairo
  });

  it("a shift that starts on the 11th and ends after midnight counts entirely under the 11th", async () => {
    // 16:00 on the 11th to 01:00 on the 12th, Cairo time (UTC+2).
    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-11', '2026-11-11T14:00:00Z', '2026-11-11T23:00:00Z', 60, 'entered from the paper log')", [agentA]));
    const rows = await sql<{ business_date: string; hours: number }>(
      `select business_date::text, sum(worked_seconds)::float / 3600 as hours from public.shift_hours
       where agent_id = $1 and business_date between '2026-11-11' and '2026-11-12' group by 1`, [agentA]);
    expect(rows).toEqual([{ business_date: "2026-11-11", hours: 8 }]);
  });

  it("rejects a shift entered under the wrong day", async () => {
    await expect(as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-12', '2026-11-11T14:00:00Z', '2026-11-11T23:00:00Z', 0, 'note')", [agentA],
    ))).rejects.toThrow(/must start on the day/);
  });

  it("refuses overlapping shifts for one agent", async () => {
    await expect(addShift(agentA, "2026-11-12", "2026-11-11T22:30:00Z", "2026-11-12T06:00:00Z")).rejects.toThrow(/overlap/);
  });
});

describe("corrections", () => {
  it("always needs a note and sane times", async () => {
    const call = (args: string) => as(db, manager, (q) => q(`select public.save_day($1, '2026-11-04', ${args})`, [agentA]));
    await expect(call("'2026-11-04T12:00:00Z', '2026-11-04T20:00:00Z', 0, '  '")).rejects.toThrow(/note is required/);
    await expect(call("'2026-11-04T12:00:00Z', '2026-11-04T11:00:00Z', 0, 'x'")).rejects.toThrow(/after clock in/);
    await expect(call("'2026-11-04T12:00:00Z', '2026-11-04T13:00:00Z', 60, 'x'")).rejects.toThrow(/shorter than the shift/);
    await expect(as(db, manager, (q) => q(
      "select public.save_day($1, current_date + 1, now() + interval '1 day', now() + interval '2 days', 0, 'x')", [agentA],
    ))).rejects.toThrow(/future/);
  });

  it("records who, the note, and the day before and after", async () => {
    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T19:00:00Z', 0, 'left early, confirmed on call')", [agentA]));
    const rows = await sql<{
      requested_by: string; status: string; note: string;
      before: { shifts: { clock_out: string }[] }; after: { shifts: { clock_out: string; source: string }[] };
    }>("select * from public.time_corrections where agent_id = $1 and business_date = '2026-11-02'", [agentA]);
    expect(rows[0]).toMatchObject({ requested_by: manager, status: "approved", note: "left early, confirmed on call" });
    expect(new Date(rows[0].before.shifts[0].clock_out).toISOString()).toBe("2026-11-02T20:00:00.000Z");
    expect(new Date(rows[0].after.shifts[0].clock_out).toISOString()).toBe("2026-11-02T19:00:00.000Z");
    expect(rows[0].after.shifts[0].source).toBe("manual");
    const audit = await sql<{ actor_id: string }>(
      "select actor_id from public.audit_log where table_name = 'shifts' and action = 'insert' order by id desc limit 1");
    expect(audit[0].actor_id).toBe(manager);
  });

  it("an agent can ask for a fix; a manager approves it by correcting the day, or declines with a reason", async () => {
    await expect(as(db, agentA, (q) => q("select public.request_fix('2026-11-05', '')"))).rejects.toThrow(/what needs fixing/);
    await expect(as(db, agentA, (q) => q("select public.request_fix(current_date + 3, 'x')"))).rejects.toThrow(/not happened/);
    const [{ request_fix: first }] = await as(db, agentA, (q) => q<{ request_fix: string }>(
      "select public.request_fix('2026-11-05', 'I worked but the app was down', '2026-11-05T12:00:00Z', '2026-11-05T20:00:00Z')"));
    const [{ request_fix: second }] = await as(db, agentA, (q) => q<{ request_fix: string }>(
      "select public.request_fix('2026-11-06', 'Please add an hour')"));
    expect(await as(db, agentB, (q) => q("select * from public.time_corrections"))).toHaveLength(0);

    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-05', '2026-11-05T12:00:00Z', '2026-11-05T20:00:00Z', 30, 'confirmed with the client', $2)", [agentA, first]));
    await expect(as(db, manager, (q) => q("select public.decline_fix($1, '')", [second]))).rejects.toThrow(/Say why/);
    await as(db, manager, (q) => q("select public.decline_fix($1, 'No call activity that hour')", [second]));
    await expect(as(db, manager, (q) => q("select public.decline_fix($1, 'again')", [second]))).rejects.toThrow(/already been answered/);

    const mine = await as(db, agentA, (q) => q<{ status: string; decision_note: string }>(
      "select status, decision_note from public.time_corrections where requested_by = $1 order by business_date", [agentA]));
    expect(mine).toEqual([
      { status: "approved", decision_note: "confirmed with the client" },
      { status: "declined", decision_note: "No call activity that hour" },
    ]);
  });

  it("marks a day absent only when it has no hours", async () => {
    await expect(as(db, manager, (q) => q("select public.set_absent($1, '2026-11-05', true, 'sick')", [agentA])))
      .rejects.toThrow(/has hours/);
    await as(db, manager, (q) => q("select public.set_absent($1, '2026-11-06', true, 'sick')", [agentA]));
    expect(await sql("select 1 from public.absences where agent_id = $1 and business_date = '2026-11-06'", [agentA])).toHaveLength(1);
    // Entering hours for that day clears the absence.
    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-06', '2026-11-06T12:00:00Z', '2026-11-06T16:00:00Z', 0, 'came in after all')", [agentA]));
    expect(await sql("select 1 from public.absences where agent_id = $1 and business_date = '2026-11-06'", [agentA])).toHaveLength(0);
  });

  it("cannot correct the day of an agent who is clocked in right now", async () => {
    await as(db, agentA, (q) => q("select public.clock_in()"));
    await expect(as(db, manager, (q) => q(
      "select public.save_day($1, app.business_date(now()), null, null, 0, 'remove')", [agentA]))).rejects.toThrow(/clocked in right now/);
    await as(db, agentA, (q) => q("select public.clock_out()"));
  });
});

describe("approving a week locks it", () => {
  it("cannot approve a week that has not ended, or one with loose ends", async () => {
    await expect(as(db, manager, (q) => q("select public.approve_week(app.week_start(app.business_date(now())))")))
      .rejects.toThrow(/once it has ended/);
    await expect(as(db, manager, (q) => q("select public.approve_week('2026-11-03')"))).rejects.toThrow(/starts on Monday/);

    await as(db, agentB, (q) => q("select public.request_fix('2026-11-04', 'missing day')"));
    await expect(as(db, manager, (q) => q("select public.approve_week('2026-11-02')"))).rejects.toThrow(/open fix requests/);
    const [{ id }] = await sql<{ id: string }>("select id from public.time_corrections where status = 'pending'");
    await as(db, manager, (q) => q("select public.decline_fix($1, 'Not scheduled that day')", [id]));
  });

  it("after approval nothing in that week can change, for anyone", async () => {
    await as(db, manager, (q) => q("select public.approve_week('2026-11-02')"));
    await expect(as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T21:00:00Z', 0, 'more')", [agentA],
    ))).rejects.toThrow(/approved and locked/);
    await expect(as(db, owner, (q) => q("select public.set_absent($1, '2026-11-07', true, 'x')", [agentA]))).rejects.toThrow(/approved and locked/);
    await expect(as(db, agentA, (q) => q("select public.request_fix('2026-11-03', 'late request')"))).rejects.toThrow(/approved and locked/);
    // Even a direct write by the database owner is refused.
    await expect(sql("update public.shifts set clock_out = clock_out + interval '1 hour' where business_date = '2026-11-02'")).rejects.toThrow(/approved and locked/);
    await expect(sql("delete from public.shifts where business_date = '2026-11-02'")).rejects.toThrow(/approved and locked/);
    // The next week is untouched.
    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-09', '2026-11-09T12:00:00Z', '2026-11-09T20:00:00Z', 0, 'ok')", [agentA]));
  });

  it("only the owner can unlock", async () => {
    await expect(as(db, manager, (q) => q("select public.unlock_week('2026-11-02')"))).rejects.toThrow(/Only the owner/);
    await as(db, owner, (q) => q("select public.unlock_week('2026-11-02')"));
    await as(db, manager, (q) => q(
      "select public.save_day($1, '2026-11-02', '2026-11-02T12:00:00Z', '2026-11-02T20:00:00Z', 0, 'restored')", [agentA]));
  });
});
