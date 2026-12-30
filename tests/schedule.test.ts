import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, createTestDb } from "./db";

let db: PGlite;
let owner: string, manager: string, finance: string, lead: string, a: string, b: string, viewer: string;
const DAY = "2027-03-06"; // a Saturday
const set = "select public.set_shift($1, $2, $3, $4, $5, $6)";
const rows = (agent: string) => db.query<Record<string, unknown>>("select * from public.shift_changes where agent_id = $1", [agent]).then((r) => r.rows);

beforeAll(async () => {
  db = await createTestDb();
  owner = await addUser(db, "o@test.dev", "owner"); manager = await addUser(db, "m@test.dev", "manager");
  finance = await addUser(db, "f@test.dev", "finance"); lead = await addUser(db, "l@test.dev", "team_lead");
  a = await addUser(db, "a@test.dev", "agent"); b = await addUser(db, "b@test.dev", "agent"); viewer = await addUser(db, "v@test.dev", "client_viewer");
  await db.query("update public.agents set team_lead_id = $1 where id = $2", [lead, a]);
}, 60_000);

describe("planning shifts", () => {
  it("an owner or manager gives an extra shift, takes it away and goes back to usual", async () => {
    await as(db, owner, (q) => q(set, [a, DAY, false, "10:00", "14:00", "Cover"]));
    expect(await rows(a)).toMatchObject([{ is_off: false, starts: "10:00:00", note: "Cover", created_by: owner }]);
    await as(db, manager, (q) => q(set, [a, DAY, true, null, null, null]));
    expect(await rows(a)).toMatchObject([{ is_off: true, starts: null, note: null }]);
    await as(db, manager, (q) => q("select public.clear_shift($1, $2)", [a, DAY]));
    expect(await rows(a)).toHaveLength(0);
  });
  it("replaces an absent mark", async () => {
    await as(db, owner, (q) => q("select public.set_absent($1, $2, true, 'Day off')", [a, "2027-03-08"]));
    await as(db, owner, (q) => q(set, [a, "2027-03-08", true, null, null, null]));
    expect((await db.query("select 1 from public.absences where agent_id = $1", [a])).rows).toHaveLength(0);
  });
  it("needs both times", async () => {
    await expect(as(db, owner, (q) => q(set, [a, DAY, false, "10:00", null, null]))).rejects.toThrow(/starts and ends/);
    await expect(as(db, owner, (q) => q(set, [a, DAY, false, "10:00", "10:00", null]))).rejects.toThrow(/different time/);
  });
  it("a team lead plans only their own agents; finance, agents and clients plan nobody", async () => {
    await db.query("update public.user_permissions set can_view = true, can_edit = true where user_id = $1 and area = 'hours'", [lead]);
    await as(db, lead, (q) => q(set, [a, DAY, true, null, null, null]));
    for (const [who, whom] of [[lead, b], [finance, a], [a, a], [viewer, a]]) {
      await expect(as(db, who, (q) => q(set, [whom, DAY, true, null, null, null]))).rejects.toThrow(/cannot change/);
    }
    await expect(as(db, null, (q) => q(set, [a, DAY, true, null, null, null]))).rejects.toThrow(/permission denied/);
  });
  it("an agent reads only their own, and nobody writes the table directly", async () => {
    await as(db, owner, (q) => q(set, [b, DAY, true, null, null, null]));
    const seen = await as(db, a, (q) => q<{ agent_id: string }>("select agent_id from public.shift_changes"));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.agent_id === a)).toBe(true);
    expect(await as(db, viewer, (q) => q("select * from public.shift_changes"))).toHaveLength(0);
    await expect(as(db, null, (q) => q("select * from public.shift_changes"))).rejects.toThrow(/permission denied/);
    await expect(as(db, owner, (q) => q("delete from public.shift_changes"))).rejects.toThrow(/permission denied/);
  });
  it("is written to the history", async () => {
    const { rows: log } = await db.query("select 1 from public.audit_log where table_name = 'shift_changes' and actor_id = $1", [owner]);
    expect(log.length).toBeGreaterThan(0);
  });
  it("leaves approved weeks alone", async () => {
    await db.query("insert into public.approved_weeks (week_start, approved_by) values ('2026-11-02', $1)", [owner]);
    await expect(as(db, owner, (q) => q(set, [a, "2026-11-03", true, null, null, null]))).rejects.toThrow(/already approved/);
  });
});
