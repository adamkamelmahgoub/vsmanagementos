// Shared by the one-time import scripts.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

export function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = out[key] === undefined ? next : [].concat(out[key], next); i++; }
  }
  return out;
}

export function stop(message) {
  console.error(message);
  process.exit(1);
}

/** The new system, with the service role. Imports are the only scripts that write with it. */
export function target() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) stop("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Every row of a query, past the 1000 row page limit. `build` returns a fresh query each time. */
export async function all(build) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) stop(`Could not read: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

/** A small CSV reader: quoted fields, commas and line breaks inside quotes, a header row. */
export function readCsv(path) {
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  return rows.map((r, n) => ({ line: n + 2, ...Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])) }));
}

/** The moment a wall-clock time happens in a time zone, for example 2026-12-01 22:30 in Africa/Cairo. */
export function zonedToUtc(date, time, timeZone) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (at) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  // Twice, so a time just after a clock change lands on the right side of it.
  let at = guess - offset(guess);
  at = guess - offset(at);
  return new Date(at);
}

/** "9:00", "09:00", "9:00 PM", "21:00:00" or an Excel day fraction, as "HH:MM". Null when it is not a time. */
export function parseTime(raw) {
  const s = String(raw ?? "").trim();
  if (/^0?\.\d+$|^[01](\.0+)?$/.test(s)) {
    const minutes = Math.round(Number(s) * 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0); }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "2026-12-01", "01/12/2026" (day first) or "1-Dec-2026", as "YYYY-MM-DD". Null when it is not a date. */
export function parseDate(raw, monthFirst = false) {
  const s = String(raw ?? "").trim();
  const pad = (n) => String(n).padStart(2, "0");
  const ok = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (m) return monthFirst ? ok(+m[3], +m[1], +m[2]) : ok(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})$/.exec(s);
  if (m) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase()) + 1;
    return month ? ok(+m[3], month, +m[1]) : null;
  }
  return null;
}
