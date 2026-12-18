// Creates the first owner login. Run once after applying the migrations:
//   npm run bootstrap:owner -- you@example.com "Your Name"
import { createClient } from "@supabase/supabase-js";

const [email, name] = [process.argv[2]?.trim().toLowerCase(), process.argv[3]?.trim()];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!email || !name || !/^\S+@\S+\.\S+$/.test(email)) {
  console.error('Usage: npm run bootstrap:owner -- you@example.com "Your Name"');
  process.exit(1);
}
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existing } = await admin.from("profiles").select("id, role").eq("email", email).maybeSingle();
if (existing) {
  console.log(`${email} already has a login (${existing.role}). Nothing changed.`);
  process.exit(0);
}

const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
if (error) {
  console.error("Could not create the login:", error.message);
  process.exit(1);
}
const { error: profileError } = await admin
  .from("profiles").insert({ id: data.user.id, email, full_name: name, role: "owner" });
if (profileError) {
  await admin.auth.admin.deleteUser(data.user.id);
  console.error("Could not create the profile:", profileError.message);
  process.exit(1);
}
console.log(`Owner created: ${name} <${email}>. Log in at /login with this email.`);
