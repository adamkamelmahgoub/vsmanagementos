import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

/** A fresh in-memory database with the Supabase shim and every migration applied. */
export async function createTestDb() {
  const db = new PGlite();
  await db.exec(readFileSync(join(root, "supabase/tests/supabase-shim.sql"), "utf8"));
  const dir = join(root, "supabase/migrations");
  for (const file of readdirSync(dir).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }
  return db;
}

export type Role = "owner" | "manager" | "finance" | "team_lead" | "agent" | "client_viewer";

/** Creates a login the way the server does (no signed-in actor). */
export async function addUser(db: PGlite, email: string, role: Role, name = email) {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [email],
  );
  const id = rows[0].id;
  await db.query(
    "insert into public.profiles (id, email, full_name, role) values ($1, $2, $3, $4)",
    [id, email, name, role],
  );
  return id;
}

/** Runs queries as a signed-in user (or as anon when userId is null), with RLS applied. */
export async function as<T>(
  db: PGlite,
  userId: string | null,
  fn: (q: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>,
): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${userId ? "authenticated" : "anon"}`);
  try {
    return await fn(async (sql, params) => (await db.query(sql, params)).rows as never);
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}
