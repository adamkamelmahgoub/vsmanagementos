"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { missingEnv } from "@/lib/env";
import { sendLoginCode } from "@/lib/email";
import { homeFor, type Role } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { step: "email" | "code"; email: string; error?: string };

const MAX_CODES = 5;
const WINDOW_MINUTES = 15;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export async function requestCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = emailSchema.safeParse(form.get("email"));
  if (!parsed.success) return { step: "email", email: String(form.get("email") ?? ""), error: "Enter your email address." };
  const email = parsed.data;
  if (missingEnv().length) return { step: "email", email, error: "The app is not set up yet. Ask the owner." };

  // From here the answer is always the same, so nobody can test which emails have a login.
  try {
    const admin = createAdminClient();
    const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
    const { count } = await admin
      .from("auth_code_requests").select("id", { count: "exact", head: true })
      .eq("email", email).gte("requested_at", since);
    if ((count ?? 0) >= MAX_CODES) return { step: "code", email };
    await admin.from("auth_code_requests").insert({ email });

    const { data: profile } = await admin
      .from("profiles").select("id, status").eq("email", email).maybeSingle();
    if (profile?.status === "active") {
      const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (error || !data.properties?.email_otp) throw error ?? new Error("No code returned");
      await sendLoginCode(email, data.properties.email_otp);
    }
  } catch (e) {
    console.error("[login] could not send code", e);
  }
  return { step: "code", email };
}

export async function verifyCode(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = emailSchema.safeParse(form.get("email"));
  const code = String(form.get("code") ?? "").replace(/\D/g, "");
  if (!email.success) return { step: "email", email: "", error: "Enter your email address." };
  const state: LoginState = { step: "code", email: email.data };
  if (code.length !== 6) return { ...state, error: "Enter the 6 digit code from the email." };

  const supabase = await createClient();
  let { error } = await supabase.auth.verifyOtp({ email: email.data, token: code, type: "email" });
  if (error) {
    // Older Supabase Auth versions file server-issued codes under "magiclink".
    ({ error } = await supabase.auth.verifyOtp({ email: email.data, token: code, type: "magiclink" }));
  }
  if (error) return { ...state, error: "That code is wrong or has expired. Check it, or send a new one." };

  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles").select("role, status").eq("id", auth.user?.id ?? "").maybeSingle();
  if (!profile || profile.status !== "active") {
    await supabase.auth.signOut();
    return { ...state, error: "This login is turned off. Ask the owner." };
  }
  await supabase.rpc("touch_login");
  redirect(homeFor(profile.role as Role));
}
