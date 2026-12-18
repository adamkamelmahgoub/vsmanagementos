import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, createTestDb } from "./db";

let db: PGlite;
let owner: string, manager: string, finance: string, lead: string;
let agentA: string, agentB: string, viewer: string;

beforeAll(async () => {
  db = await createTestDb();
  owner = await addUser(db, "owner@test.dev", "owner");
  manager = await addUser(db, "manager@test.dev", "manager");
  finance = await addUser(db, "finance@test.dev", "finance");
  lead = await addUser(db, "lead@test.dev", "team_lead");
  agentA = await addUser(db, "a@test.dev", "agent");
  agentB = await addUser(db, "b@test.dev", "agent");
  viewer = await addUser(db, "client@test.dev", "client_viewer");
}, 60_000);

const TABLES = [
  "profiles", "user_permissions", "role_default_permissions",
  "settings", "audit_log", "auth_code_requests",
];

describe("anon key", () => {
  it.each(TABLES)("cannot read %s", async (table) => {
    await expect(as(db, null, (q) => q(`select * from public.${table}`))).rejects.toThrow(/permission denied/);
  });

  it("cannot call the app functions", async () => {
    await expect(as(db, null, (q) => q("select public.touch_login()"))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q("select * from public.company_basics()"))).rejects.toThrow(/permission denied/);
  });
});

describe("agent", () => {
  it("sees only their own profile, never another agent's", async () => {
    const rows = await as(db, agentA, (q) => q<{ id: string }>("select id from public.profiles"));
    expect(rows.map((r) => r.id)).toEqual([agentA]);
    const other = await as(db, agentA, (q) => q("select * from public.profiles where id = $1", [agentB]));
    expect(other).toHaveLength(0);
  });

  it("sees only their own permissions, and they are all off", async () => {
    const rows = await as(db, agentA, (q) =>
      q<{ user_id: string; can_view: boolean }>("select user_id, can_view from public.user_permissions"));
    expect(rows.length).toBe(11);
    expect(rows.every((r) => r.user_id === agentA && !r.can_view)).toBe(true);
  });

  it("cannot read settings (exchange rate) or the audit log", async () => {
    expect(await as(db, agentA, (q) => q("select * from public.settings"))).toHaveLength(0);
    expect(await as(db, agentA, (q) => q("select * from public.audit_log"))).toHaveLength(0);
  });

  it("gets the basics every user needs, without the exchange rate", async () => {
    const rows = await as(db, agentA, (q) => q("select * from public.company_basics()"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("egp_per_usd");
    expect(rows[0]).toMatchObject({ timezone: "Africa/Cairo", pay_period_days: 14 });
  });

  it("cannot change their own role, status or anyone's profile", async () => {
    const changed = await as(db, agentA, (q) =>
      q("update public.profiles set role = 'owner' where id = $1 returning id", [agentA]));
    expect(changed).toHaveLength(0);
    const other = await as(db, agentA, (q) =>
      q("update public.profiles set full_name = 'x' where id = $1 returning id", [agentB]));
    expect(other).toHaveLength(0);
  });

  it("cannot give themselves permissions or invite users", async () => {
    const changed = await as(db, agentA, (q) =>
      q("update public.user_permissions set can_view = true where user_id = $1 returning area", [agentA]));
    expect(changed).toHaveLength(0);
    await expect(as(db, agentA, (q) =>
      q("insert into public.profiles (id, email, full_name, role) values (gen_random_uuid(), 'x@test.dev', 'x', 'agent')"),
    )).rejects.toThrow(/row-level security/);
  });

  it("cannot change settings or write to the audit log", async () => {
    const changed = await as(db, agentA, (q) => q("update public.settings set egp_per_usd = 1 returning id"));
    expect(changed).toHaveLength(0);
    await expect(as(db, agentA, (q) =>
      q("insert into public.audit_log (action, table_name) values ('insert', 'x')"))).rejects.toThrow(/permission denied/);
    await expect(as(db, agentA, (q) => q("delete from public.audit_log"))).rejects.toThrow(/permission denied/);
  });
});

describe("client viewer", () => {
  it("sees only their own profile and no settings", async () => {
    const rows = await as(db, viewer, (q) => q<{ id: string }>("select id from public.profiles"));
    expect(rows.map((r) => r.id)).toEqual([viewer]);
    expect(await as(db, viewer, (q) => q("select * from public.settings"))).toHaveLength(0);
    expect(await as(db, viewer, (q) => q("select * from public.audit_log"))).toHaveLength(0);
  });
});

describe("manager, finance and team lead", () => {
  it("manager sees agents and team leads but no other staff by default, and reads settings", async () => {
    const rows = await as(db, manager, (q) => q<{ id: string }>("select id from public.profiles"));
    expect(rows.map((r) => r.id).sort()).toEqual([manager, lead, agentA, agentB].sort());
    expect(await as(db, manager, (q) => q("select * from public.settings"))).toHaveLength(1);
    expect(await as(db, manager, (q) => q("update public.settings set company_name = 'x' returning id"))).toHaveLength(0);
  });

  it("role defaults match the design", async () => {
    const areas = async (id: string) =>
      (await db.query<{ area: string }>(
        "select area from public.user_permissions where user_id = $1 and can_view order by area", [id],
      )).rows.map((r) => r.area);
    expect(await areas(manager)).toEqual(["agents", "hours", "activity", "hiring", "clients"]);
    expect(await areas(finance)).toEqual(["payroll", "billing"]);
    expect(await areas(lead)).toEqual(["hours", "activity"]);
    expect(await areas(owner)).toHaveLength(11);
  });

  it("team lead can never be given payroll, even by the owner", async () => {
    await expect(as(db, owner, (q) =>
      q("update public.user_permissions set can_view = true where user_id = $1 and area = 'payroll'", [lead]),
    )).rejects.toThrow(/never see pay/);
  });

  it("agents and client viewers can never be given an area", async () => {
    await expect(as(db, owner, (q) =>
      q("update public.user_permissions set can_view = true where user_id = $1 and area = 'payroll'", [viewer]),
    )).rejects.toThrow(/only see their own data/);
  });

  it("a manager given Users edit can invite and pause, but not touch roles, owners or themselves", async () => {
    await as(db, owner, (q) =>
      q("update public.user_permissions set can_view = true, can_edit = true where user_id = $1 and area = 'users'", [manager]));
    const seen = await as(db, manager, (q) => q("select id from public.profiles"));
    expect(seen.length).toBe(7);

    await expect(as(db, manager, (q) =>
      q("update public.profiles set role = 'owner' where id = $1", [agentB]))).rejects.toThrow(/Only the owner/);
    await expect(as(db, manager, (q) =>
      q("update public.profiles set role = 'finance' where id = $1", [agentB]))).rejects.toThrow(/Only the owner can change a role/);
    await expect(as(db, manager, (q) =>
      q("update public.profiles set status = 'paused' where id = $1", [owner]))).rejects.toThrow(/Only the owner/);
    await expect(as(db, manager, (q) =>
      q("update public.profiles set full_name = 'Me' where id = $1", [manager]))).rejects.toThrow(/your own login/);
    // Cannot forge login history or who invited someone.
    await expect(as(db, manager, (q) =>
      q("update public.profiles set first_login_at = now() where id = $1", [agentB]))).rejects.toThrow(/permission denied/);
    await expect(as(db, manager, (q) =>
      q("update public.profiles set invited_by = $1 where id = $2", [manager, agentB]))).rejects.toThrow(/permission denied/);
    // Still cannot flip switches.
    const flipped = await as(db, manager, (q) =>
      q("update public.user_permissions set can_view = true where user_id = $1 and area = 'payroll' returning area", [manager]));
    expect(flipped).toHaveLength(0);

    const paused = await as(db, manager, (q) =>
      q("update public.profiles set status = 'paused' where id = $1 returning id", [agentB]));
    expect(paused).toHaveLength(1);
    await as(db, owner, (q) => q("update public.profiles set status = 'active' where id = $1", [agentB]));
    await as(db, owner, (q) =>
      q("update public.user_permissions set can_view = false, can_edit = false where user_id = $1 and area = 'users'", [manager]));
  });
});

describe("owner and login state", () => {
  it("owner sees everyone, settings and the audit log", async () => {
    expect((await as(db, owner, (q) => q("select id from public.profiles"))).length).toBe(7);
    expect(await as(db, owner, (q) => q("select * from public.settings"))).toHaveLength(1);
    expect((await as(db, owner, (q) => q("select * from public.audit_log"))).length).toBeGreaterThan(0);
  });

  it("a paused user loses access at once, even with a live session", async () => {
    await as(db, owner, (q) => q("update public.profiles set status = 'paused' where id = $1", [finance]));
    const perms = await as(db, finance, (q) => q("select * from public.settings"));
    expect(perms).toHaveLength(0);
    expect(await as(db, finance, (q) => q("select * from public.company_basics()"))).toHaveLength(0);
    await as(db, owner, (q) => q("update public.profiles set status = 'active' where id = $1", [finance]));
  });

  it("the last active owner cannot be paused, removed or demoted", async () => {
    for (const sql of [
      "update public.profiles set status = 'paused' where id = $1",
      "update public.profiles set status = 'removed' where id = $1",
      "update public.profiles set role = 'manager' where id = $1",
    ]) {
      await expect(as(db, owner, (q) => q(sql, [owner]))).rejects.toThrow(/at least one active owner/);
    }
  });

  it("nobody can delete a profile: history is kept", async () => {
    await expect(as(db, owner, (q) => q("delete from public.profiles where id = $1", [agentB])))
      .rejects.toThrow(/permission denied/);
  });

  it("changing a role resets the switches to that role's defaults", async () => {
    await as(db, owner, (q) => q("update public.profiles set role = 'finance' where id = $1", [agentB]));
    const rows = await db.query<{ area: string }>(
      "select area from public.user_permissions where user_id = $1 and can_edit order by area", [agentB]);
    expect(rows.rows.map((r) => r.area)).toEqual(["payroll", "billing"]);
    await as(db, owner, (q) => q("update public.profiles set role = 'agent' where id = $1", [agentB]));
  });

  it("touch_login records first and last login", async () => {
    await as(db, agentA, (q) => q("select public.touch_login()"));
    const { rows } = await db.query<{ first_login_at: Date | null; last_login_at: Date | null }>(
      "select first_login_at, last_login_at from public.profiles where id = $1", [agentA]);
    expect(rows[0].first_login_at).not.toBeNull();
    expect(rows[0].last_login_at).not.toBeNull();
  });
});

describe("audit log", () => {
  it("records who, what, before and after", async () => {
    await as(db, owner, (q) => q("update public.settings set egp_per_usd = 50.25"));
    const { rows } = await db.query<{
      actor_id: string; actor_email: string; action: string;
      before: { egp_per_usd: number | null }; after: { egp_per_usd: number };
    }>("select * from public.audit_log where table_name = 'settings' order by id desc limit 1");
    expect(rows[0]).toMatchObject({ actor_id: owner, actor_email: "owner@test.dev", action: "update" });
    expect(rows[0].before.egp_per_usd).toBeNull();
    expect(Number(rows[0].after.egp_per_usd)).toBe(50.25);
  });

  it("records inserts and permission changes", async () => {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.audit_log where table_name = 'profiles' and action = 'insert'");
    expect(rows[0].n).toBe(7);
    const perms = await db.query<{ n: number }>(
      "select count(*)::int as n from public.audit_log where table_name = 'user_permissions'");
    expect(perms.rows[0].n).toBeGreaterThan(0);
  });

  it("saving the same switches or settings again adds nothing to the log", async () => {
    const count = async () =>
      (await db.query<{ n: number }>("select count(*)::int as n from public.audit_log")).rows[0].n;
    const before = await count();
    await as(db, owner, (q) => q(
      `insert into public.user_permissions (user_id, area, can_view, can_edit)
       select user_id, area, can_view, can_edit from public.user_permissions where user_id = $1
       on conflict (user_id, area) do update set can_view = excluded.can_view, can_edit = excluded.can_edit`, [manager]));
    await as(db, owner, (q) => q("update public.settings set company_name = company_name"));
    expect(await count()).toBe(before);
  });

  it("rejects an unknown time zone", async () => {
    await expect(as(db, owner, (q) => q("update public.settings set timezone = 'Mars/Olympus'")))
      .rejects.toThrow(/time zone/);
  });
});
