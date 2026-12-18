// One-time move of a client's results from the old tracker (a different Supabase project)
// into this system's ordinary metrics. Nothing here is special to one client: the old
// tracker's metrics become a metric set, its lead types become a breakdown, and each
// count becomes a metric entry on the day of the shift it was counted in.
//
// The old project is only ever read. This script contains no write to it.
//
//   Needs in .env.local:  OLD_SUPABASE_URL, OLD_SUPABASE_SERVICE_ROLE_KEY  (old project, read)
//
//   Check, changing nothing:   npm run import:results -- --client "Client name"
//   Import:                    npm run import:results -- --client "Client name" --apply
//   Compare old and new:       npm run import:results -- --client "Client name" --compare [--report docs/comparison.md]
//
//   --create               make the client if it does not exist yet
//   --slug usp             set the address of its no-login results page (left switched off until you turn it on)
//   --map old@x=new@y      when an agent has a different email in the new system (repeatable)
//   --allow-unmatched      import counts from agents with no login here, without an agent name
//
// Running it again adds nothing: every count is remembered by its id in the old tracker.
// Old shifts are not imported as hours. Hours come from the hours log (import-hours.mjs).
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { all, args, stop, target } from "./lib.mjs";

const a = args();
const clientName = typeof a.client === "string" ? a.client.trim() : "";
if (!clientName) stop('Usage: npm run import:results -- --client "Client name" [--apply | --compare]');
const oldUrl = process.env.OLD_SUPABASE_URL, oldKey = process.env.OLD_SUPABASE_SERVICE_ROLE_KEY;
if (!oldUrl || !oldKey) stop("Set OLD_SUPABASE_URL and OLD_SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
if (oldUrl === process.env.NEXT_PUBLIC_SUPABASE_URL) stop("OLD_SUPABASE_URL is the new project. It must be the old tracker.");

const old = createClient(oldUrl, oldKey, { auth: { persistSession: false, autoRefreshToken: false } });
const db = target();
const DIM = "lead_type";

// ---- Read the old tracker
const [metrics, leadTypes, targets, shifts, events] = await Promise.all([
  all(() => old.from("metrics").select("key, label, is_primary, sort_order, active").order("sort_order").order("key")),
  all(() => old.from("lead_types").select("key, label").order("key")),
  all(() => old.from("targets").select("metric_key, per_hours, target_value").order("metric_key")),
  all(() => old.from("shifts").select("id, agent_id, work_date").order("id")),
  all(() => old.from("count_events").select("id, shift_id, lead_type, metric_key, delta, reason, created_at").order("id")),
]);
const agentIds = [...new Set(shifts.map((s) => s.agent_id))];
const oldPeople = agentIds.length ? await all(() => old.from("profiles").select("id, email, full_name").in("id", agentIds).order("id")) : [];
const leadLabel = new Map(leadTypes.map((l) => [l.key, l.label]));
const shiftById = new Map(shifts.map((s) => [s.id, s]));
const label = (key) => leadLabel.get(key) ?? key;

const oldTotals = new Map(); // "metric|lead type label" -> total
const oldByDay = new Map(); // "date|metric" -> total
for (const e of events) {
  const day = shiftById.get(e.shift_id)?.work_date;
  if (!day) continue;
  oldTotals.set(`${e.metric_key}|${label(e.lead_type)}`, (oldTotals.get(`${e.metric_key}|${label(e.lead_type)}`) ?? 0) + e.delta);
  oldByDay.set(`${day}|${e.metric_key}`, (oldByDay.get(`${day}|${e.metric_key}`) ?? 0) + e.delta);
}
const orphans = events.filter((e) => !shiftById.has(e.shift_id)).length;
console.log(`Old tracker: ${metrics.length} metrics, ${leadTypes.length} lead types, ${shifts.length} shifts, ${events.length} counts.`);
if (orphans) console.log(`  ${orphans} counts belong to a shift that no longer exists and are left out.`);

// ---- The client in the new system
let { data: client, error: clientError } = await db.from("clients").select("id, name").ilike("name", clientName).maybeSingle();
if (clientError) stop(`Could not read clients: ${clientError.message}. Are the migrations applied?`);

if (a.compare) {
  if (!client) stop(`There is no client called "${clientName}" in the new system yet.`);
  const defs = await all(() => db.from("metric_definitions").select("id, key").eq("client_id", client.id).order("id"));
  const keyOf = new Map(defs.map((d) => [d.id, d.key]));
  const entries = defs.length
    ? await all(() => db.from("metric_entries").select("id, metric_id, business_date, value, dims").in("metric_id", defs.map((d) => d.id)).order("id"))
    : [];
  const newTotals = new Map(), newByDay = new Map();
  for (const e of entries) {
    const key = keyOf.get(e.metric_id);
    const t = `${key}|${e.dims?.[DIM] ?? "Not set"}`;
    newTotals.set(t, (newTotals.get(t) ?? 0) + Number(e.value));
    newByDay.set(`${e.business_date}|${key}`, (newByDay.get(`${e.business_date}|${key}`) ?? 0) + Number(e.value));
  }
  const lines = [`# Old tracker and new system, side by side: ${client.name}`, "", `Compared on ${new Date().toISOString().slice(0, 10)}.`, "",
    "## Totals by metric and lead type", "", "| Metric | Lead type | Old | New | Same |", "| --- | --- | ---: | ---: | --- |"];
  let different = 0;
  for (const k of [...new Set([...oldTotals.keys(), ...newTotals.keys()])].sort()) {
    const [metric, lead] = k.split("|");
    const o = oldTotals.get(k) ?? 0, n = newTotals.get(k) ?? 0;
    if (o !== n) different++;
    lines.push(`| ${metric} | ${lead} | ${o} | ${n} | ${o === n ? "Yes" : "NO"} |`);
  }
  const days = [...new Set([...oldByDay.keys(), ...newByDay.keys()])].sort().filter((k) => (oldByDay.get(k) ?? 0) !== (newByDay.get(k) ?? 0));
  lines.push("", "## Days that differ", "");
  if (!days.length) lines.push("None. Every metric matches on every day.");
  else {
    lines.push("| Day | Metric | Old | New |", "| --- | --- | ---: | ---: |");
    for (const k of days) { const [day, metric] = k.split("|"); lines.push(`| ${day} | ${metric} | ${oldByDay.get(k) ?? 0} | ${newByDay.get(k) ?? 0} |`); }
  }
  lines.push("", different || days.length ? `**${different} totals and ${days.length} day totals differ.**` : "**Everything matches.**", "");
  const text = lines.join("\n");
  if (typeof a.report === "string") { writeFileSync(a.report, text); console.log(`Comparison written to ${a.report}`); }
  else console.log(`\n${text}`);
  process.exit(different || days.length ? 1 : 0);
}

// ---- Agents: old id -> new id, by email
const maps = new Map([].concat(a.map ?? []).filter((m) => typeof m === "string" && m.includes("=")).map((m) => m.toLowerCase().split("=")));
const { data: people } = await db.from("profiles").select("id, email, role");
const newByEmail = new Map((people ?? []).map((p) => [p.email.toLowerCase(), p]));
const agentOf = new Map();
const unmatched = [];
for (const p of oldPeople) {
  const email = (p.email ?? "").toLowerCase();
  const match = newByEmail.get(maps.get(email) ?? email);
  if (match?.role === "agent") agentOf.set(p.id, match.id);
  else unmatched.push(email || p.id);
}
if (unmatched.length) {
  console.log(`\n${unmatched.length} agent(s) in the old tracker have no agent login here with the same email. Their email is shown to you only, not stored:`);
  for (const u of unmatched) console.log(`  ${u}`);
  if (!a["allow-unmatched"]) stop('\nInvite them as agents first, or pass --map old@x=new@y, or --allow-unmatched to import their counts without a name.');
}

// ---- What will be written
const options = leadTypes.map((l) => l.label);
const dayTarget = new Map(targets.map((t) => [t.metric_key, Number(t.target_value)]));
const defs = metrics.map((m, i) => ({
  key: m.key, name: m.label, scope: "client", kind: "number", fill: "agent",
  target_day: dayTarget.get(m.key) ?? null,
  dimensions: [{ key: DIM, label: "Lead type", options }],
  show_agent: m.active, show_client: m.active, show_today: m.active && m.is_primary, position: i, is_archived: !m.active,
}));
const usable = events.filter((e) => shiftById.has(e.shift_id));
const unknownMetric = [...new Set(usable.map((e) => e.metric_key))].filter((k) => !metrics.some((m) => m.key === k));
if (unknownMetric.length) stop(`Counts use metrics the old tracker no longer lists: ${unknownMetric.join(", ")}. Nothing was imported.`);

console.log(`\nWould create ${defs.length} metrics for "${client?.name ?? clientName}" (${defs.filter((d) => !d.is_archived).length} active, ${defs.filter((d) => d.is_archived).length} archived) with the breakdown Lead type: ${options.join(", ")}.`);
console.log(`Would import ${usable.length} counts, from ${shifts.map((s) => s.work_date).sort()[0] ?? "-"} to ${shifts.map((s) => s.work_date).sort().at(-1) ?? "-"}.`);
if (!a.apply) {
  if (!client) console.log(`There is no client called "${clientName}" yet. Add --create to make it during the import.`);
  console.log("\nThis was a check. Nothing was changed. Add --apply to import.");
  process.exit(0);
}

// ---- Write to the new system
if (!client) {
  if (!a.create) stop(`There is no client called "${clientName}". Create it on the Clients screen, or add --create.`);
  const made = await db.from("clients").insert({ name: clientName }).select("id, name").single();
  if (made.error) stop(`Could not create the client: ${made.error.message}`);
  client = made.data;
}
if (typeof a.slug === "string") {
  const { error } = await db.from("client_details").upsert({ client_id: client.id, public_slug: a.slug.toLowerCase() }, { onConflict: "client_id" });
  if (error) stop(`Could not set the page address: ${error.message}`);
}

const have = await all(() => db.from("metric_definitions").select("id, key").eq("client_id", client.id).order("id"));
const metricId = new Map(have.map((d) => [d.key, d.id]));
let madeMetrics = 0;
for (const d of defs) {
  if (metricId.has(d.key)) continue;
  const { data, error } = await db.from("metric_definitions").insert({ ...d, client_id: client.id }).select("id").single();
  if (error) stop(`Could not create the metric "${d.name}": ${error.message}`);
  metricId.set(d.key, data.id);
  madeMetrics++;
}

const prefix = `results:${client.id}:`;
const done = new Set((await all(() => db.from("metric_entries").select("import_ref").like("import_ref", `${prefix}%`).order("import_ref"))).map((r) => r.import_ref));
const fresh = usable.filter((e) => !done.has(prefix + e.id)).map((e) => {
  const shift = shiftById.get(e.shift_id);
  return {
    metric_id: metricId.get(e.metric_key), agent_id: agentOf.get(shift.agent_id) ?? null, business_date: shift.work_date,
    value: e.delta, dims: { [DIM]: label(e.lead_type) }, note: e.reason ?? null, created_at: e.created_at, import_ref: prefix + e.id,
  };
});
let added = 0;
for (let i = 0; i < fresh.length; i += 500) {
  const { error } = await db.from("metric_entries").upsert(fresh.slice(i, i + 500), { onConflict: "import_ref", ignoreDuplicates: true });
  if (error) stop(`Stopped after ${added} counts: ${error.message}. Run it again to carry on.`);
  added += Math.min(500, fresh.length - i);
}
console.log(`\nDone. ${madeMetrics} metrics created, ${added} counts added, ${usable.length - fresh.length} were already there.`);
console.log("Now run it with --compare to check the two systems side by side.");
