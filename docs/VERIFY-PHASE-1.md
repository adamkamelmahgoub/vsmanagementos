# Phase 1: what to click to verify

Do the first-time setup in the README first (environment, migration, Supabase Auth settings, first owner).

## Login

1. Open the app signed out. Any address sends you to **Log in**.
2. Enter the owner email and press **Send login code**. An email from `info@victorysync.com` arrives with a 6 digit code.
3. Enter the code. You land on **Today**.
4. Enter an email that has no login. The screen says the same thing and no email is sent.
5. Enter a wrong code. You see "That code is wrong or has expired".

## Users

1. **Users**, then **Invite user**. Invite a second address of yours as **Manager**. They get an invite email, and their row shows "Invited, not logged in yet".
2. Open the manager. Under **Access**, Agents, Hours, Activity, Hiring and Clients are on. Turn **Payroll: view** on and save. The list now shows Payroll in their summary.
3. Press **Reset to Manager defaults**. Payroll goes off again.
4. Change the role to **Team lead** and save. The switches reset to Hours and Activity, and the Payroll switches are greyed out ("Team leads never see pay").
5. Invite another address as **Agent**. The Users list shows "1 agent" as one row; **Edit** opens the list of agents.
6. Open the agent. **Access** says they only see their own hours, results and pay, with no switches.
7. Press **Pause login** on the agent. Log in as that agent in a private window: no code arrives. Turn the login back on and it works again; the agent lands on the agent app with Today, Hours, Results and Pay tabs.
8. While an agent is logged in, pause them. Their next click sends them to the login page with "This login is paused".
9. **Remove user**, then confirm. They move to **Removed users** at the bottom. Invite the same email again and they come back with their history.
10. Open your own owner row. There is no pause or remove button, and the database refuses to pause or demote the last active owner.
11. Each user page shows **History**: who invited them, role changes, switch changes, pauses and logins.

## Permissions in the menu

1. Log in as the manager. The menu shows only Today, Agents, Hours, Activity, Hiring and Clients. No Users, no Settings, no Payroll.
2. Type `/users`, `/settings` or `/payroll` in the address bar as the manager. You are sent back to Today.
3. Type `/today` as the agent. You are sent to the agent app.

## Settings (owner only)

1. **Settings** shows Company, Pay periods, Hours and money, Email sender.
2. Pay periods shows "Current period: Tue 15 Dec 2026 to Mon 28 Dec 2026, 10 workdays". Change the length or workdays and the preview updates before you save.
3. Set the exchange rate and save. **History** (top right) shows "changed exchange rate from empty to …" with your name and the time.

## Phone

Open the app on a phone, or narrow the browser window. The sidebar becomes a top bar with a menu button, and the agent app tabs move to the bottom.

## Automated checks

`npm test` runs 38 tests against the real migrations, including:

- The anon key cannot read any table or call any function.
- An agent sees only their own profile and switches, never another agent's, and cannot read settings (exchange rate) or the audit log.
- A client viewer sees only their own profile and no settings.
- Agents and client viewers can never be given an area; team leads can never be given Payroll, even by the owner.
- A paused user loses access at once.
- The last active owner cannot be paused, removed or demoted. Profiles cannot be deleted.
- The audit log records who, what, before and after, and cannot be written to or deleted from directly.
- Pay period dates: 15 to 28 December 2026 with 10 workdays, repeating every 14 days across year ends and leap days.

Pay, cost and shift tables do not exist yet. Their access tests (an agent cannot read another agent's hours or pay, a client viewer cannot read pay or cost, cross-midnight shifts, payroll math) are added with those tables in phases 2, 3 and 5.
