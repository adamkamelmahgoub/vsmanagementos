// Joins migrations into one file to paste into the Supabase SQL editor in a single go.
//   npm run db:bundle            every migration after 0001
//   npm run db:bundle -- 0005    every migration from 0005 on
// The result is supabase/pending.sql (not committed). It runs as one transaction: all of it or none.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const from = process.argv[2] ?? "0002";
const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql") && f.slice(0, 4) >= from).sort();
if (!files.length) { console.error(`No migrations from ${from} on.`); process.exit(1); }
const body = files.map((f) => `-- ===== ${f} =====\n${readFileSync(`${dir}/${f}`, "utf8").trim()}\n`).join("\n");
writeFileSync("supabase/pending.sql", `begin;\n\n${body}\ncommit;\n`);
console.log(`supabase/pending.sql written: ${files.join(", ")}`);
