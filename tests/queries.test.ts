import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./db";

/**
 * Reads every database call in the app and checks it against the real schema:
 * the table exists, the selected columns exist and the signed-in role may read them,
 * and each function exists with those argument names. Catches typos that only
 * show up when a screen is opened.
 */
const root = join(__dirname, "..");
const files: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(name)) files.push(p);
  }
})(join(root, "src"));

type Call = { file: string; client: string; table: string; columns: string[] };
type Rpc = { file: string; name: string; args: string[] };
const selects: Call[] = [];
const filters: Call[] = [];
const writes: (Call & { how: "insert" | "update" })[] = [];

/** Top-level keys of an object literal that starts at `at` ("{"). Spreads and nested objects are skipped. */
function literalKeys(src: string, at: number): string[] {
  let depth = 0, end = at;
  for (; end < src.length; end++) {
    if ("{[(".includes(src[end])) depth++;
    if ("}])".includes(src[end])) depth--;
    if (depth === 0) break;
  }
  let flat = "", d = 0;
  for (const ch of src.slice(at + 1, end)) {
    if ("{[(".includes(ch)) d++;
    if (d === 0) flat += ch;
    if ("}])".includes(ch)) d--;
  }
  return flat.split(",").map((part) => part.trim()).filter((part) => part && !part.startsWith("..."))
    .map((part) => /^"?([a-z_][a-z0-9_]*)"?\s*(:|$)/.exec(part)?.[1] ?? "").filter(Boolean);
}
const upserts: { file: string; table: string; keys: string[] }[] = [];
const rpcs: Rpc[] = [];
const tables = new Set<string>();

/** Top-level, plain column names of a select list. Embedded tables and aliases are skipped. */
function plainColumns(list: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of list + ",") {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  return out.filter((c) => /^[a-z_][a-z0-9_]*$/.test(c));
}

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const name = relative(root, file).replace(/\\/g, "/");
  for (const m of src.matchAll(/(\w+)\s*\.from\("(\w+)"\)(?:\s*\.select\(\s*"([^"]*)")?/g)) {
    tables.add(m[2]);
    if (m[3] !== undefined) selects.push({ file: name, client: m[1], table: m[2], columns: plainColumns(m[3]) });
  }
  for (const m of src.matchAll(/(\w+)\s*\.from\("(\w+)"\)/g)) {
    const rest = src.slice(m.index! + m[0].length);
    const stop = Math.min(...[rest.indexOf('.from("'), rest.indexOf(";\n"), rest.length].filter((n) => n >= 0));
    const chain = rest.slice(0, stop);
    const cols = [...chain.matchAll(/\.(?:eq|neq|in|gte|lte|gt|lt|is|order|like|ilike)\(\s*"([a-z_][a-z0-9_]*)"/g)].map((c) => c[1]);
    if (cols.length) filters.push({ file: name, client: m[1], table: m[2], columns: cols });
    const w = /^\s*\.(insert|update|upsert)\(\s*\[?\s*\{/.exec(chain);
    const up = /^\s*\.upsert\([\s\S]*?onConflict:\s*"([^"]+)"/.exec(chain);
    if (up) upserts.push({ file: name, table: m[2], keys: up[1].split(",").map((k) => k.trim()) });
    if (w) {
      const at = m.index! + m[0].length + w[0].length - 1;
      writes.push({ file: name, client: m[1], table: m[2], how: w[1] === "update" ? "update" : "insert", columns: literalKeys(src, at) });
    }
  }
  for (const m of src.matchAll(/\.rpc\(\s*"(\w+)"(?:\s*,\s*\{([^}]*)\})?/g)) {
    rpcs.push({ file: name, name: m[1], args: [...(m[2] ?? "").matchAll(/\b(p_\w+)\b\s*[:,]|\b(p_\w+)\s*$/g)].map((a) => a[1] ?? a[2]) });
  }
}

let columns: Map<string, Set<string>>;
let readable: Set<string>;
let writable: Set<string>;
let functions: Map<string, string[][]>;

beforeAll(async () => {
  const db = await createTestDb();
  const cols = await db.query<{ t: string; c: string; ok: boolean; ins: boolean; upd: boolean }>(
    `select c.table_name t, c.column_name c,
            has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'select') ok,
            has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'insert') ins,
            has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'update') upd
       from information_schema.columns c where c.table_schema = 'public'`);
  columns = new Map();
  readable = new Set();
  writable = new Set();
  for (const r of cols.rows) {
    if (!columns.has(r.t)) columns.set(r.t, new Set());
    columns.get(r.t)!.add(r.c);
    if (r.ok) readable.add(`${r.t}.${r.c}`);
    if (r.ins) writable.add(`insert:${r.t}.${r.c}`);
    if (r.upd) writable.add(`update:${r.t}.${r.c}`);
  }
  const fns = await db.query<{ n: string; a: string[] | null }>(
    `select p.proname n, p.proargnames a from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'`);
  functions = new Map();
  for (const r of fns.rows) functions.set(r.n, [...(functions.get(r.n) ?? []), r.a ?? []]);
});

describe("the app's database calls match the schema", () => {
  it("finds the calls", () => {
    expect(tables.size).toBeGreaterThan(15);
    expect(rpcs.length).toBeGreaterThan(20);
  });
  it("only uses tables that exist", () => {
    expect([...tables].filter((t) => !columns.has(t))).toEqual([]);
  });
  it("may update the key columns of every upsert, which the API also sets", () => {
    expect(upserts.length).toBeGreaterThan(3);
    const bad = upserts.flatMap((u) => u.keys.filter((k) => !writable.has(`update:${u.table}.${k}`)).map((k) => `${u.file}: ${u.table}.${k}`));
    expect(bad).toEqual([]);
  });
  it("only selects columns that exist", () => {
    const bad = selects.flatMap((s) => s.columns.filter((c) => !columns.get(s.table)?.has(c)).map((c) => `${s.file}: ${s.table}.${c}`));
    expect(bad).toEqual([]);
  });
  it("only selects columns a signed-in user is allowed to read (service-role calls aside)", () => {
    const bad = selects.filter((s) => !/admin/i.test(s.client)).flatMap((s) =>
      s.columns.filter((c) => columns.get(s.table)?.has(c) && !readable.has(`${s.table}.${c}`)).map((c) => `${s.file}: ${s.table}.${c}`));
    expect(bad).toEqual([]);
  });
  it("only filters and sorts on columns that exist and may be read", () => {
    const bad = filters.flatMap((s) => s.columns
      .filter((c) => !columns.get(s.table)?.has(c) || (!/admin/i.test(s.client) && !readable.has(`${s.table}.${c}`)))
      .map((c) => `${s.file}: ${s.table}.${c}`));
    expect(bad).toEqual([]);
  });
  it("only writes columns that exist and that a signed-in user may write (service-role calls aside)", () => {
    expect(writes.length).toBeGreaterThan(15);
    const bad = writes.flatMap((s) => s.columns
      .filter((c) => !columns.get(s.table)?.has(c) || (!/admin/i.test(s.client) && !writable.has(`${s.how}:${s.table}.${c}`)))
      .map((c) => `${s.file}: ${s.how} ${s.table}.${c}`));
    expect(bad).toEqual([]);
  });
  it("only calls functions that exist, with argument names they accept", () => {
    const bad = rpcs.flatMap((r) => {
      const sigs = functions.get(r.name);
      if (!sigs) return [`${r.file}: ${r.name}() does not exist`];
      const ok = sigs.some((sig) => r.args.every((a) => sig.includes(a)));
      return ok ? [] : [`${r.file}: ${r.name}(${r.args.join(", ")}) vs (${sigs.map((s) => s.join(", ")).join(" | ")})`];
    });
    expect(bad).toEqual([]);
  });
});
