import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, createTestDb } from "./db";

// Metrics, payroll math, client access, the public page, billing, sales and hiring.
// The pay period used here is 17 to 30 November 2026 (two periods before the first real one),
// so it has always ended whenever the tests run.
const P = "2026-11-17";

let db: PGlite;
let owner: string, manager: string, finance: string, lead: string;
let agentA: string, agentB: string, viewer: string, otherViewer: string;
let acme: string, globex: string;
let booked: string, dials: string, rate: string, globexMetric: string, hidden: string;

const sql = <R = Record<string, unknown>>(q: string, p?: unknown[]) => db.query<R>(q, p).then((r) => r.rows);

async function addShift(agent: string, client: string, date: string, inAt: string, outAt: string | null) {
  const rows = await sql<{ id: string }>(
    "insert into public.shifts (agent_id, client_id, business_date, clock_in, clock_out) values ($1, $2, $3, $4, $5) returning id",
    [agent, client, date, inAt, outAt]);
  return rows[0].id;
}
const entry = (metric: string, agent: string, date: string, value: number, dims = "{}") =>
  sql("insert into public.metric_entries (metric_id, agent_id, business_date, value, dims) values ($1, $2, $3, $4, $5)",
    [metric, agent, date, value, dims]);

beforeAll(async () => {
  db = await createTestDb();
  owner = await addUser(db, "owner@test.dev", "owner", "Olive Owner");
  manager = await addUser(db, "manager@test.dev", "manager");
  finance = await addUser(db, "finance@test.dev", "finance");
  lead = await addUser(db, "lead@test.dev", "team_lead");
  agentA = await addUser(db, "a@test.dev", "agent", "Amira Hassan");
  agentB = await addUser(db, "b@test.dev", "agent", "Basel Nour");
  viewer = await addUser(db, "client@test.dev", "client_viewer");
  otherViewer = await addUser(db, "client2@test.dev", "client_viewer");

  acme = (await sql<{ id: string }>("insert into public.clients (name) values ('Acme') returning id"))[0].id;
  globex = (await sql<{ id: string }>("insert into public.clients (name) values ('Globex') returning id"))[0].id;
  await sql("update public.client_details set bill_rate_usd = 11, public_slug = 'acme', public_page = true where client_id = $1", [acme]);
  await sql("update public.client_details set bill_rate_usd = 9, public_slug = 'globex' where client_id = $1", [globex]);
  await sql("update public.profiles set client_id = $1 where id = $2", [acme, viewer]);
  await sql("update public.profiles set client_id = $1 where id = $2", [globex, otherViewer]);
  await sql("update public.settings set egp_per_usd = 50");
  await sql("update public.agents set team_lead_id = $1 where id = $2", [lead, agentA]);
  await sql("insert into public.assignments (agent_id, client_id, started_on) values ($1, $2, '2026-11-01'), ($3, $4, '2026-11-01')",
    [agentA, acme, agentB, globex]);
  await sql("insert into public.agent_rates (agent_id, effective_from, hourly_rate_egp) values ($1, '2026-01-01', 100), ($2, '2026-01-01', 120)",
    [agentA, agentB]);

  const metric = async (client: string, key: string, name: string, extra = "") =>
    (await sql<{ id: string }>(
      `insert into public.metric_definitions (key, name, scope, client_id, show_client ${extra ? ", fill, formula" : ""})
       values ($1, $2, 'client', $3, true ${extra}) returning id`, [key, name, client]))[0].id;
  booked = await metric(acme, "booked", "Meetings booked");
  dials = await metric(acme, "dials", "Dials");
  rate = await metric(acme, "book_rate", "Booking rate", ", 'calculated', 'booked / dials * 100'");
  globexMetric = await metric(globex, "booked", "Booked");
  hidden = (await sql<{ id: string }>(
    "insert into public.metric_definitions (key, name, scope, client_id, show_client) values ('complaints', 'Complaints', 'client', $1, false) returning id",
    [acme]))[0].id;

  // Agent A: 8h, 7.5h (30 minute break) and 1h20m. 16.8333 hours in all.
  await addShift(agentA, acme, "2026-11-17", "2026-11-17T12:00:00Z", "2026-11-17T20:00:00Z");
  const withBreak = await addShift(agentA, acme, "2026-11-18", "2026-11-18T12:00:00Z", "2026-11-18T20:00:00Z");
  await sql("insert into public.breaks (shift_id, started_at, ended_at) values ($1, '2026-11-18T15:00:00Z', '2026-11-18T15:30:00Z')", [withBreak]);
  await addShift(agentA, acme, "2026-11-24", "2026-11-24T12:00:00Z", "2026-11-24T13:20:00Z");
  // Agent B: starts on the last day of the period and ends after midnight. All 6 hours belong to the 30th.
  await addShift(agentB, globex, "2026-11-30", "2026-11-30T20:00:00Z", "2026-12-01T02:00:00Z");

  // Week of 16 Nov: a tie at 2. Week of 23 Nov: A leads 5 to 3.
  await entry(booked, agentA, "2026-11-17", 2);
  await entry(booked, agentB, "2026-11-18", 2);
  await entry(booked, agentA, "2026-11-24", 5);
  await entry(booked, agentB, "2026-11-24", 3);
  await entry(dials, agentA, "2026-11-24", 50);
  await entry(hidden, agentA, "2026-11-24", 4);
  await entry(globexMetric, agentB, "2026-11-24", 9);
}, 60_000);

describe("anon key", () => {
  const tables = ["metric_definitions", "metric_entries", "agent_rates", "agent_rate_now", "bonus_rules", "payroll_adjustments",
    "payroll_lines", "payslips", "client_details", "client_tasks", "report_schedules", "report_sends",
    "invoices", "invoice_lines", "deals", "sales_activity", "commissions", "candidates"];
  it.each(tables)("cannot read %s", async (t) => {
    await expect(as(db, null, (q) => q(`select * from public.${t}`))).rejects.toThrow(/permission denied/);
  });
  it.each([
    "select * from public.payroll_overview('2026-11-17')", "select * from public.my_pay('2026-11-17')",
    "select * from public.client_money('2026-11-17', '2026-11-30')", "select public.my_client_page('2026-11-17', '2026-11-30')",
    "select public.log_metric(gen_random_uuid(), 1)", "select public.win_deal(gen_random_uuid())",
    "select public.build_invoice(gen_random_uuid(), '2026-11-17')",
  ])("cannot run %s", async (stmt) => {
    await expect(as(db, null, (q) => q(stmt))).rejects.toThrow(/permission denied/);
  });

  it("can open a public results page, and gets results only", async () => {
    const rows = await as(db, null, (q) => q<{ page: Record<string, unknown> }>(
      "select public.public_client_page('acme', '2026-11-17', '2026-11-30') as page"));
    const page = rows[0].page as { client: string; metrics: { key: string; shared: boolean }[]; entries: { metric_id: string }[] };
    expect(page.client).toBe("Acme");
    expect(page.metrics.map((m) => m.key).sort()).toEqual(["book_rate", "booked", "dials"]);
    expect(page.entries.some((e) => e.metric_id === hidden || e.metric_id === globexMetric)).toBe(false);
    const text = JSON.stringify(page).toLowerCase();
    for (const word of ["rate_egp", "bill_rate", "cost", "profit", "hourly", "globex", "hassan", "complaints"]) {
      expect(text).not.toContain(word);
    }
  });

  it("gets nothing for a client whose public page is off, or an unknown address", async () => {
    for (const slug of ["globex", "nope"]) {
      const rows = await as(db, null, (q) => q<{ page: unknown }>("select public.public_client_page($1, '2026-11-17', '2026-11-30') as page", [slug]));
      expect(rows[0]?.page ?? null).toBeNull();
    }
  });
});

describe("client viewer", () => {
  it.each(["agent_rates", "payroll_lines", "payslips", "payroll_adjustments", "agent_pay", "client_details", "invoices",
    "invoice_lines", "commissions", "deals", "shifts", "shift_hours", "agents", "metric_entries", "metric_definitions",
    "bonus_rules", "candidates", "report_schedules"])("reads nothing from %s", async (t) => {
    expect(await as(db, viewer, (q) => q(`select * from public.${t}`))).toHaveLength(0);
  });

  it("cannot read pay, cost or profit through any function", async () => {
    await expect(as(db, viewer, (q) => q("select * from public.client_money('2026-11-17', '2026-11-30')"))).rejects.toThrow(/cannot see/);
    await expect(as(db, viewer, (q) => q("select * from public.payroll_overview('2026-11-17')"))).rejects.toThrow(/cannot see/);
    expect(await as(db, viewer, (q) => q("select * from public.my_pay('2026-11-17')"))).toHaveLength(0);
  });

  it("sees their own client's results and no other client's", async () => {
    const mine = await as(db, viewer, (q) => q<{ page: { client: string } }>("select public.my_client_page('2026-11-17', '2026-11-30') as page"));
    expect(mine[0].page.client).toBe("Acme");
    expect(JSON.stringify(mine[0].page)).not.toContain(globexMetric);
    const names = await as(db, viewer, (q) => q<{ name: string }>("select name from public.clients"));
    expect(names.map((n) => n.name)).toEqual(["Acme"]);
  });
});

describe("metrics", () => {
  it("an agent sees only the metrics of their own client", async () => {
    const rows = await as(db, agentA, (q) => q<{ id: string }>("select id from public.metric_definitions"));
    expect(rows.map((r) => r.id)).not.toContain(globexMetric);
    expect(rows.map((r) => r.id)).toContain(booked);
  });

  it("an agent logs their own numbers, never below zero, never for another client", async () => {
    const total = await as(db, agentA, (q) => q<{ t: string }>("select public.log_metric($1, 3) as t", [dials]));
    expect(Number(total[0].t)).toBe(3);
    const set = await as(db, agentA, (q) => q<{ t: string }>("select public.set_metric_total($1, 10) as t", [dials]));
    expect(Number(set[0].t)).toBe(10);
    await expect(as(db, agentA, (q) => q("select public.log_metric($1, -11)", [dials]))).rejects.toThrow(/below zero/);
    await expect(as(db, agentA, (q) => q("select public.log_metric($1, 1)", [globexMetric]))).rejects.toThrow(/not one of your numbers/);
    await expect(as(db, agentA, (q) => q("select public.log_metric($1, 1)", [rate]))).rejects.toThrow(/not one of your numbers/);
  });

  it("keeps every change as its own row", async () => {
    const rows = await sql("select value from public.metric_entries where metric_id = $1 and agent_id = $2 and business_date > '2026-12-01'", [dials, agentA]);
    expect(rows.length).toBe(2);
  });

  it("an agent cannot read another agent's entries, or write entries directly", async () => {
    const rows = await as(db, agentA, (q) => q<{ agent_id: string }>("select agent_id from public.metric_entries"));
    expect(rows.every((r) => r.agent_id === agentA)).toBe(true);
    await expect(as(db, agentA, (q) => q("insert into public.metric_entries (metric_id, agent_id, business_date, value) values ($1, $2, '2026-11-25', 99)", [booked, agentA])))
      .rejects.toThrow(/permission denied/);
    await expect(as(db, agentA, (q) => q("select public.enter_metric($1, $2, '2026-11-25', 99)", [booked, agentA]))).rejects.toThrow(/cannot enter/);
  });

  it("a team lead sees entries for their own agents only; only Metrics edit can define metrics", async () => {
    const rows = await as(db, lead, (q) => q<{ agent_id: string }>("select agent_id from public.metric_entries"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.agent_id === agentA)).toBe(true);
    await expect(as(db, manager, (q) => q("insert into public.metric_definitions (key, name) values ('x', 'X')"))).rejects.toThrow(/row-level security/);
    await as(db, owner, (q) => q("insert into public.metric_definitions (key, name) values ('x', 'X')"));
  });

  it("a manager can correct an agent's number for a day", async () => {
    await as(db, manager, (q) => q("select public.enter_metric($1, $2, '2026-11-25', 4)", [dials, agentA]));
    const rows = await sql<{ v: string }>("select sum(value) as v from public.metric_entries where metric_id = $1 and business_date = '2026-11-25'", [dials]);
    expect(Number(rows[0].v)).toBe(4);
  });
});

describe("payroll math", () => {
  beforeAll(async () => {
    await as(db, finance, (q) => q("insert into public.bonus_rules (name, kind, metric_id, amount_egp) values ('Top booker', 'top_per_week', $1, 300), ('Per booking', 'per_unit', $1, 10)", [booked]));
    await as(db, finance, (q) => q("insert into public.payroll_adjustments (agent_id, period_start, kind, amount_egp, note) values ($1, $2, 'bonus', 50, 'Covered a shift'), ($1, $2, 'deduction', 20, 'Headset')", [agentA, P]));
  });

  it("hours times rate, plus bonuses, minus deductions, on the exact time worked", async () => {
    const rows = await as(db, finance, (q) => q<Record<string, string>>("select * from public.payroll_overview($1)", [P]));
    const a = rows.find((r) => r.agent_id === agentA)!;
    expect(a.status).toBe("to_check");
    expect(Number(a.seconds)).toBe(8 * 3600 + 7.5 * 3600 + 4800);
    expect(Number(a.hours)).toBe(16.83);
    expect(Number(a.rate_egp)).toBe(100);
    expect(Number(a.base_egp)).toBe(1683.33);
    // Top booker twice (a tie, then a win), 7 bookings at 10, and a 50 bonus.
    expect(Number(a.bonus_egp)).toBe(300 + 300 + 70 + 50);
    expect(Number(a.deduction_egp)).toBe(20);
    expect(Number(a.total_egp)).toBe(1683.33 + 720 - 20);
  });

  it("a shift that crosses midnight is paid in the period of the day it started", async () => {
    const rows = await as(db, finance, (q) => q<Record<string, string>>("select * from public.payroll_overview($1)", [P]));
    const b = rows.find((r) => r.agent_id === agentB)!;
    expect(Number(b.hours)).toBe(6);
    expect(Number(b.base_egp)).toBe(720);
    // B shared the top spot in the first week only, and booked 5.
    expect(Number(b.bonus_egp)).toBe(300 + 50);
    const next = await as(db, finance, (q) => q<Record<string, string>>("select * from public.payroll_overview('2026-12-01')"));
    expect(Number(next.find((r) => r.agent_id === agentB)!.seconds)).toBe(0);
  });

  it("only people with Payroll can see or approve; nothing is approved before the period ends", async () => {
    await expect(as(db, manager, (q) => q("select * from public.payroll_overview($1)", [P]))).rejects.toThrow(/cannot see payroll/);
    await expect(as(db, manager, (q) => q("select public.approve_payroll($1, $2)", [agentA, P]))).rejects.toThrow(/cannot approve/);
    await expect(as(db, agentA, (q) => q("select public.approve_payroll($1, $2)", [agentA, P]))).rejects.toThrow(/cannot approve/);
    await expect(as(db, finance, (q) => q("select public.approve_payroll($1, current_date)", [agentA]))).rejects.toThrow(/once the pay period has ended/);
  });

  it("approving freezes the numbers and locks the hours", async () => {
    await as(db, finance, (q) => q("select public.approve_payroll($1, $2)", [agentA, P]));
    const line = (await sql<Record<string, string>>("select * from public.payroll_lines where agent_id = $1", [agentA]))[0];
    expect(line.status).toBe("approved");
    expect(Number(line.total_egp)).toBe(2383.33);
    await expect(as(db, owner, (q) => q("select public.save_day($1, '2026-11-17', '2026-11-17T12:00:00Z', '2026-11-17T21:00:00Z', 0, 'late change')", [agentA])))
      .rejects.toThrow(/locked/);
    await expect(as(db, finance, (q) => q("insert into public.payroll_adjustments (agent_id, period_start, kind, amount_egp, note) values ($1, $2, 'bonus', 1, 'x')", [agentA, P])))
      .rejects.toThrow(/already approved/);
    await expect(sql("update public.shifts set clock_out = clock_out + interval '1 hour' where agent_id = $1 and business_date = '2026-11-17'", [agentA]))
      .rejects.toThrow(/locked/);
    // A later rule change does not move an approved total.
    await sql("update public.bonus_rules set amount_egp = 999 where kind = 'per_unit'");
    const again = await as(db, finance, (q) => q<Record<string, string>>("select * from public.payroll_overview($1)", [P]));
    expect(Number(again.find((r) => r.agent_id === agentA)!.total_egp)).toBe(2383.33);
    await sql("update public.bonus_rules set amount_egp = 10 where kind = 'per_unit'");
  });

  it("only the owner can reopen, and only before it is paid", async () => {
    await expect(as(db, finance, (q) => q("select public.reopen_payroll($1, $2)", [agentA, P]))).rejects.toThrow(/Only the owner/);
    await as(db, owner, (q) => q("select public.reopen_payroll($1, $2)", [agentA, P]));
    await as(db, finance, (q) => q("select public.approve_payroll($1, $2)", [agentA, P]));
  });

  it("marking paid records how and when, and creates the payslip", async () => {
    await expect(as(db, finance, (q) => q("select public.mark_paid($1, $2, 'Bank')", [agentB, P]))).rejects.toThrow(/Approve this agent/);
    await as(db, finance, (q) => q("select public.mark_paid($1, $2, 'Bank transfer')", [agentA, P]));
    const line = (await sql<Record<string, string>>("select * from public.payroll_lines where agent_id = $1", [agentA]))[0];
    expect(line.status).toBe("paid");
    expect(line.paid_method).toBe("Bank transfer");
    const slip = (await sql<{ data: Record<string, unknown> }>("select data from public.payslips where agent_id = $1", [agentA]))[0];
    expect(Number(slip.data.total_egp)).toBe(2383.33);
    await expect(as(db, owner, (q) => q("select public.reopen_payroll($1, $2)", [agentA, P]))).rejects.toThrow(/cannot be reopened/);
  });

  it("an agent sees their own pay and payslip, never anyone else's", async () => {
    const mine = await as(db, agentA, (q) => q<Record<string, string>>("select * from public.my_pay($1)", [P]));
    expect(mine).toHaveLength(1);
    expect(mine[0].agent_id).toBe(agentA);
    for (const t of ["payslips", "payroll_lines", "agent_rates", "payroll_adjustments"]) {
      const rows = await as(db, agentA, (q) => q<{ agent_id: string }>(`select agent_id from public.${t}`));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.agent_id === agentA)).toBe(true);
    }
    expect(await as(db, agentB, (q) => q("select * from public.payslips"))).toHaveLength(0);
    await expect(as(db, agentA, (q) => q("select * from public.payroll_overview($1)", [P]))).rejects.toThrow(/cannot see payroll/);
  });

  it("a team lead and a manager never see rates, payroll or payslips", async () => {
    for (const who of [lead, manager]) {
      for (const t of ["agent_rates", "payroll_lines", "payslips", "payroll_adjustments", "bonus_rules"]) {
        expect(await as(db, who, (q) => q(`select * from public.${t}`))).toHaveLength(0);
      }
      const now = await as(db, who, (q) => q<{ hourly_rate_egp: string | null }>("select hourly_rate_egp from public.agent_rate_now"));
      expect(now.every((r) => r.hourly_rate_egp === null)).toBe(true);
    }
  });

  it("a rate change applies from the next period unless the current one is chosen", async () => {
    const start = (await sql<{ d: string }>("select app.period_start(app.business_date(now()))::text as d"))[0].d;
    const from = await as(db, finance, (q) => q<{ d: string }>("select public.set_agent_rate($1, 150)::text as d", [agentB]));
    expect(from[0].d).not.toBe(start);
    let now = (await sql<{ r: string; n: string }>("select hourly_rate_egp as r, next_rate_egp as n from public.agent_rate_now where agent_id = $1", [agentB]))[0];
    expect(Number(now.r)).toBe(120);
    expect(Number(now.n)).toBe(150);
    const chosen = await as(db, finance, (q) => q<{ d: string }>("select public.set_agent_rate($1, 140, true)::text as d", [agentB]));
    expect(chosen[0].d).toBe(start);
    now = (await sql<{ r: string; n: string }>("select hourly_rate_egp as r, next_rate_egp as n from public.agent_rate_now where agent_id = $1", [agentB]))[0];
    expect(Number(now.r)).toBe(140);
    expect(now.n).toBeNull();
    // The past period keeps the rate it had.
    const past = await as(db, finance, (q) => q<Record<string, string>>("select * from public.payroll_overview($1)", [P]));
    expect(Number(past.find((r) => r.agent_id === agentB)!.rate_egp)).toBe(120);
    await expect(as(db, manager, (q) => q("select public.set_agent_rate($1, 1)", [agentB]))).rejects.toThrow(/cannot change pay/);
  });
});

describe("client money", () => {
  it("bill, cost and profit come from the same clocked hours", async () => {
    const rows = await as(db, owner, (q) => q<Record<string, string>>("select * from public.client_money($1, '2026-11-30')", [P]));
    const a = rows.find((r) => r.client_id === acme)!;
    expect(Number(a.bill_usd)).toBe(185.17); // 16.8333 h x $11
    expect(Number(a.cost_egp)).toBe(1683.33);
    expect(Number(a.cost_usd)).toBe(33.67);
  });

  it("a manager sees what to bill but not what agents cost", async () => {
    const rows = await as(db, manager, (q) => q<Record<string, string | null>>("select * from public.client_money($1, '2026-11-30')", [P]));
    const a = rows.find((r) => r.client_id === acme)!;
    expect(Number(a.bill_usd)).toBe(185.17);
    expect(a.cost_egp).toBeNull();
    expect(a.cost_usd).toBeNull();
  });

  it("agents and team leads cannot see client money or details", async () => {
    for (const who of [agentA, lead]) {
      await expect(as(db, who, (q) => q("select * from public.client_money($1, '2026-11-30')", [P]))).rejects.toThrow(/cannot see/);
      expect(await as(db, who, (q) => q("select * from public.client_details"))).toHaveLength(0);
    }
  });

  it("a new client gets its details row and onboarding checklist", async () => {
    const tasks = await sql("select label from public.client_tasks where client_id = $1", [acme]);
    expect(tasks).toHaveLength(5);
  });
});

describe("billing", () => {
  let invoice: string;
  it("builds a draft from clocked hours and the bill rate", async () => {
    await expect(as(db, manager, (q) => q("select public.build_invoice($1, $2)", [acme, P]))).rejects.toThrow(/cannot create invoices/);
    invoice = (await as(db, finance, (q) => q<{ id: string }>("select public.build_invoice($1, $2) as id", [acme, P])))[0].id;
    const inv = (await sql<Record<string, string>>("select * from public.invoices where id = $1", [invoice]))[0];
    expect(inv.status).toBe("draft");
    expect(Number(inv.total_usd)).toBe(185.13); // 16.83 h x $11
    // Building again refreshes the same draft instead of making another.
    const again = (await as(db, finance, (q) => q<{ id: string }>("select public.build_invoice($1, $2) as id", [acme, P])))[0].id;
    expect(again).toBe(invoice);
  });

  it("extra lines change the total while it is a draft; sending locks it", async () => {
    await as(db, finance, (q) => q("insert into public.invoice_lines (invoice_id, description, amount_usd, position) values ($1, 'Set-up fee', 100, 1)", [invoice]));
    expect(Number((await sql<{ t: string }>("select total_usd as t from public.invoices where id = $1", [invoice]))[0].t)).toBe(285.13);
    await as(db, finance, (q) => q("select public.mark_invoice_sent($1, array['billing@acme.test'])", [invoice]));
    const inv = (await sql<Record<string, string>>("select status, due_on - issued_on as days from public.invoices where id = $1", [invoice]))[0];
    expect(inv.status).toBe("sent");
    expect(Number(inv.days)).toBe(14);
    await expect(as(db, finance, (q) => q("insert into public.invoice_lines (invoice_id, description, amount_usd) values ($1, 'Late', 5)", [invoice])))
      .rejects.toThrow(/Only a draft/);
    await expect(as(db, finance, (q) => q("select public.build_invoice($1, $2)", [acme, P]))).rejects.toThrow(/already invoiced/);
    await as(db, finance, (q) => q("select public.mark_invoice_paid($1)", [invoice]));
  });

  it("people without Billing see no invoices", async () => {
    for (const who of [manager, lead, agentA]) {
      expect(await as(db, who, (q) => q("select * from public.invoices"))).toHaveLength(0);
    }
  });
});

describe("sales and hiring", () => {
  it("winning a deal creates the client and the caller's commission", async () => {
    await sql("insert into public.user_permissions (user_id, area, can_view, can_edit) values ($1, 'sales', true, true) on conflict (user_id, area) do update set can_view = true, can_edit = true", [manager]);
    const deal = (await as(db, manager, (q) => q<{ id: string }>(
      "insert into public.deals (company, monthly_value_usd, caller_id) values ('Initech', 4000, $1) returning id", [agentA])))[0].id;
    await expect(as(db, manager, (q) => q("update public.deals set stage = 'won' where id = $1", [deal]))).rejects.toThrow(/Mark as won/);
    await as(db, manager, (q) => q("select public.win_deal($1)", [deal]));
    expect(await sql("select 1 from public.clients where name = 'Initech'")).toHaveLength(1);
    const c = (await sql<{ amount_usd: string; caller_id: string }>("select amount_usd, caller_id from public.commissions where deal_id = $1", [deal]))[0];
    expect(Number(c.amount_usd)).toBe(400);
    expect(c.caller_id).toBe(agentA);
    await expect(as(db, manager, (q) => q("update public.deals set monthly_value_usd = 1 where id = $1", [deal]))).rejects.toThrow(/cannot be changed/);
    expect(await as(db, finance, (q) => q("select * from public.deals"))).toHaveLength(0);
  });

  it("a candidate cannot be marked hired without an agent profile", async () => {
    const id = (await as(db, manager, (q) => q<{ id: string }>("insert into public.candidates (full_name, email) values ('Dina Farouk', 'dina@test.dev') returning id")))[0].id;
    await expect(as(db, manager, (q) => q("update public.candidates set stage = 'hired' where id = $1", [id]))).rejects.toThrow(/agent profile first/);
    await as(db, manager, (q) => q("update public.candidates set stage = 'interview' where id = $1", [id]));
    expect(await as(db, finance, (q) => q("select * from public.candidates"))).toHaveLength(0);
    expect(await as(db, agentA, (q) => q("select * from public.candidates"))).toHaveLength(0);
  });
});

describe("audit", () => {
  it("records payroll, metric and invoice changes with who did them", async () => {
    const rows = await sql<{ table_name: string; actor_id: string | null }>(
      "select table_name, actor_id from public.audit_log where table_name in ('payroll_lines', 'metric_entries', 'invoices', 'bonus_rules', 'deals')");
    for (const t of ["payroll_lines", "metric_entries", "invoices", "bonus_rules", "deals"]) {
      expect(rows.some((r) => r.table_name === t && r.actor_id !== null)).toBe(true);
    }
  });
});
