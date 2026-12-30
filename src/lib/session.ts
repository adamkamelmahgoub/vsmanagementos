import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

type Raw = {
  profile: { id: string; email: string; full_name: string; role: string; status: string; client_id?: string | null } | null;
  permissions: { area: string; can_view: boolean; can_edit: boolean }[];
  basics: {
    company_name: string; timezone: string; pay_period_anchor: string; pay_period_days: number;
    workdays: number[]; default_daily_limit_hours: number; idle_minutes?: number;
  } | null;
  /** The database is missing updates this version of the app needs. */
  outdated?: boolean;
};

/**
 * Who is signed in, their switches and the company basics: one database call per request.
 *
 * The proxy has already checked the login with Supabase on this request. Here the session is
 * only read from the cookie, and the database works out who it belongs to from the signed
 * token, so a made-up cookie gets nothing back.
 */
export const loadSession = cache(async (): Promise<Raw | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) return null;

  const { data, error } = await supabase.rpc("whoami");
  if (!error) {
    const raw = data as Raw | null;
    return raw?.profile ? raw : null;
  }

  // A database that does not have the whoami function yet: read the same things the longer way.
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;
  const [{ data: profile }, { data: permissions }, { data: basics }] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, role, status").eq("id", userId).maybeSingle(),
    supabase.from("user_permissions").select("area, can_view, can_edit").eq("user_id", userId),
    supabase.rpc("company_basics").maybeSingle(),
  ]);
  if (!profile) return null;
  return { profile, permissions: permissions ?? [], basics: (basics as Raw["basics"]) ?? null, outdated: error.code === "PGRST202" };
});
