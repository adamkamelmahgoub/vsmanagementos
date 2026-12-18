// One-time import of the Excel hours log.
//
//   1. In Excel: File > Save As > CSV UTF-8. The first row must be the headings:
//        email, date, start, end, break_minutes, client
//      email          the agent's login email in this system (invite the agents first)
//      date           the day the shift started: 2026-12-01, 01/12/2026 (day first) or 1-Dec-2026
//      start, end     company time: 14:00, 2:00 PM. An end at or before the start means the next day.
//      break_minutes  optional, unpaid minutes inside the shift
//      client         optional, the client's name exactly as it is on the Clients screen
//   2. Check it, changing nothing:   npm run import:hours -- hours.csv
//   3. Import it:                    npm run import:hours -- hours.csv --apply
//
// Add --month-first when dates are written month/day/year.
// Running it again adds nothing: each row is remembered by agent, date and start time.
// Rows are added as manager-entered shifts. A break is stored as one block in the middle
// of the shift, because the log only has its length. Approved weeks and pay periods are never touched.
import { args, parseDate, parseTime, readCsv, stop, target, zonedToUtc } from "./lib.mjs";

const a = args();
const file = a._[0];
if (!file) stop("Usage: npm run import:hours -- hours.csv [--apply] [--month-first]");

const db = target();
const { data: settings, error: settingsError } = await db.from("settings").select("timezone").maybeSingle();
if (settingsError) stop(`Could not read settings: ${settingsError.message}`);
const timeZone = settings?.timezone ?? "Africa/Cairo";

const [{ data: people, error: e1 }, { data: clients, error: e2 }] = await Promise.all([
  db.from("profiles").select("id, email, role"),
  db.from("clients").select("id, name"),
]);
if (e1 || e2) stop(`Could not read agents or clients: ${(e1 ?? e2).message}. Are the migrations applied?`);
const agentByEmail = new Map(people.filter((p) => p.role === "agent").map((p) => [p.email.toLowerCase(), p.id]));
const clientByName = new Map(clients.map((c) => [c.name.trim().toLowerCase(), c.id]));

const rows = readCsv(file);
const problems = [];
const shifts = [];
for (const r of rows) {
  const fail = (why) => problems.push(`Line ${r.line}: ${why}`);
  const email = (r.email ?? "").toLowerCase();
  const agent = agentByEmail.get(email);
  if (!agent) { fail(`no agent with the email "${r.email ?? ""}"`); continue; }
  const date = parseDate(r.date, a["month-first"] === true);
  if (!date) { fail(`"${r.date ?? ""}" is not a date`); continue; }
  const start = parseTime(r.start), end = parseTime(r.end);
  if (!start || !end) { fail(`"${r.start ?? ""}" to "${r.end ?? ""}" is not a pair of times`); continue; }
  const clockIn = zonedToUtc(date, start, timeZone);
  let clockOut = zonedToUtc(date, end, timeZone);
  if (clockOut <= clockIn) {
    const next = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + 1)).toISOString().slice(0, 10);
    clockOut = zonedToUtc(next, end, timeZone);
  }
  const minutes = (clockOut - clockIn) / 60000;
  if (minutes > 16 * 60) { fail(`the shift is ${(minutes / 60).toFixed(1)} hours long, which looks like a typing mistake`); continue; }
  const breakMinutes = r.break_minutes ? Number(r.break_minutes) : 0;
  if (!Number.isFinite(breakMinutes) || breakMinutes < 0 || breakMinutes >= minutes) { fail(`break of "${r.break_minutes}" minutes does not fit in the shift`); continue; }
  let client = null;
  if (r.client) {
    client = clientByName.get(r.client.toLowerCase());
    if (!client) { fail(`no client called "${r.client}"`); continue; }
  }
  shifts.push({ line: r.line, email, date, breakMinutes, minutes, row: {
    agent_id: agent, client_id: client, business_date: date, clock_in: clockIn.toISOString(), clock_out: clockOut.toISOString(),
    source: "manual", import_ref: `hours:${email}:${date}:${start}`,
  } });
}

const seen = new Set();
for (const s of shifts) {
  if (seen.has(s.row.import_ref)) problems.push(`Line ${s.line}: the same agent, date and start time appears twice`);
  seen.add(s.row.import_ref);
}

const hours = shifts.reduce((n, s) => n + (s.minutes - s.breakMinutes) / 60, 0);
console.log(`${rows.length} rows read. ${shifts.length} shifts understood, ${hours.toFixed(2)} paid hours, ${new Set(shifts.map((s) => s.email)).size} agents.`);
if (shifts.length) console.log(`From ${shifts.map((s) => s.date).sort()[0]} to ${shifts.map((s) => s.date).sort().at(-1)}. Times are read as ${timeZone}.`);
if (problems.length) {
  console.log(`\n${problems.length} problems:`);
  for (const p of problems.slice(0, 50)) console.log(`  ${p}`);
  if (problems.length > 50) console.log(`  and ${problems.length - 50} more`);
  stop("\nNothing was imported. Fix the file and run it again.");
}
if (!a.apply) {
  console.log("\nThis was a check. Nothing was changed. Add --apply to import.");
  process.exit(0);
}

let added = 0, already = 0, failed = 0;
for (const s of shifts) {
  const { data: had } = await db.from("shifts").select("id").eq("import_ref", s.row.import_ref).maybeSingle();
  if (had) { already++; continue; }
  const { data: made, error } = await db.from("shifts").insert(s.row).select("id").single();
  if (error) { failed++; console.log(`  Line ${s.line}: not imported, ${error.message}`); continue; }
  if (s.breakMinutes > 0) {
    const from = new Date(Date.parse(s.row.clock_in) + ((s.minutes - s.breakMinutes) / 2) * 60000);
    const { error: breakError } = await db.from("breaks").insert({
      shift_id: made.id, started_at: from.toISOString(), ended_at: new Date(from.getTime() + s.breakMinutes * 60000).toISOString(),
    });
    if (breakError) console.log(`  Line ${s.line}: the shift was imported but its break was not, ${breakError.message}`);
  }
  added++;
}
console.log(`\nDone. ${added} shifts added, ${already} were already there, ${failed} could not be added.`);
if (failed) process.exit(1);
