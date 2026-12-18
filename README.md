# Victory Sync OS

All-in-one management system for Victory Sync LLC: agents, hours, payroll, clients, sales, billing, reports and metrics.

Next.js (App Router, TypeScript) on Vercel, Supabase (Postgres, Auth, row level security), Tailwind CSS, Resend for email.

## Build status

| Phase | What | Status |
| --- | --- | --- |
| 1 | Foundation: design system, login by email code, roles and permissions, audit log, Settings, Users | Built, see [docs/VERIFY-PHASE-1.md](docs/VERIFY-PHASE-1.md) |
| 2 | Agents, shifts, clock in and out, Hours, corrections, agent Today and Hours | Built, see [docs/VERIFY-PHASE-2.md](docs/VERIFY-PHASE-2.md) |
| 3 | Pay periods, Payroll, bonus rules, payslips, agent Pay, Excel import | Not started |
| 4 | Metrics engine, agent number entry, Activity, agent Results | Not started |
| 5 | Clients, public results page, Reports, USP migration | Not started |
| 6 | Billing and invoices | Not started |
| 7 | Sales pipeline and commissions, Hiring | Not started |
| 8 | Today screen rules, owner daily summary email | Not started |

## First-time setup

1. **Install:** `npm install`
2. **Environment:** copy `.env.example` to `.env.local` and fill in the Supabase URL and keys and the Resend API key. Never commit `.env.local`.
3. **Database:** apply every file in `supabase/migrations/` to the new Supabase project, in order (Supabase SQL editor, or `supabase db push` with the Supabase CLI).
4. **Supabase Auth settings** (Dashboard, Authentication):
   - Turn **off** "Allow new users to sign up". Logins are only created by invites.
   - Email OTP length: **6**. Email OTP expiry: 600 seconds is a good value.
   - No Supabase email templates or SMTP are needed. The app issues the code on the server and sends it through Resend.
5. **Resend:** verify the `victorysync.com` domain so mail can be sent from `info@victorysync.com`.
6. **First owner:** `npm run bootstrap:owner -- you@example.com "Your Name"`
7. **Run:** `npm run dev`, open http://localhost:3000 and log in with the owner email.

On Vercel, set the same environment variables in the project settings, with `NEXT_PUBLIC_APP_URL` set to the live address.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app locally |
| `npm test` | Database security tests (row level security, permissions, audit log) and pay period tests |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

## How it is put together

- `design/` is the visual reference: the exported canvas plus one readable source file per mock-up board. Sample names and numbers in it are placeholders and are never seeded.
- `supabase/migrations/` is the database. Every table has row level security and nothing is granted to the anon key. Every insert, update and delete is written to `audit_log` by a trigger, with who, before, after and when.
- `tests/` runs the real migrations in an in-memory Postgres (PGlite) with a small stand-in for Supabase's `auth` schema, then checks access as each role.
- `src/proxy.ts` keeps the session fresh and sends signed-out visitors to `/login`.
- `src/lib/auth.ts` is the one place that reads who is signed in. Screens call `requireArea("payroll")` and similar.
- Writes go through the signed-in user's own Supabase session, so row level security and the audit log always apply. The service role key is used only to create logins and issue login codes.
- Times are stored in UTC and shown in the company time zone from Settings.
