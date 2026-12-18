# Phase 2: what to click to verify

First apply `supabase/migrations/0002_agents_hours.sql` to the Supabase project (SQL Editor, paste, run once).

Use a second email address of your own as a test agent.

## Agents (as the owner)

1. **Agents**, then **Add agent**. Enter a name and your second email. You land on the agent's edit screen.
2. Choose **Add a new client…**, type a client name, set a shift (for example 13:30 to 22:00), shift days, and a phone. Save.
3. On the same edit screen, under **Pay**, set an hourly rate and "Paid by". Save.
4. The agent's profile shows the client, rate, daily limit, shift, phone, paid by and app login, with **Edit**, **Change rate** and **Turn off login**.
5. Add a note. It shows with your name and the time.
6. **Turn off login**, then try to log in as the agent: no code arrives. Turn it back on.

## Agent app (as the agent, ideally on a phone)

1. Log in. **Today** shows the round **Clock in** button, your client, shift and daily limit.
2. **Clock in**. The status changes to "Working" and the button to **Clock out**. Pressing Clock in twice is refused.
3. **Start a break**, wait a minute, **End break**. Breaks today shows the minutes.
4. **Clock out**. Today's hours exclude the break.
5. **Hours** lists the day with in and out times, the break, the hours and the period total. There is no way to edit a time.
6. **Ask for a fix**: choose the day, say what is wrong, optionally give times. Send. It shows under "Your fix requests" as Waiting.

## Hours (as the owner)

1. **Hours** shows the week grid: agents by days, totals and a status. The agent's day shows their hours; while they are clocked in it shows "now".
2. The agent's request shows under **Fix requests**. **Review** opens the day with their proposed times filled in. Enter a note and **Save times**; the request becomes Fixed on the agent's Hours tab with your note as the reply. Or **Decline request** with a reason.
3. Select any past day in the grid. Without a note the correction is refused. Enter a clock out earlier than the clock in (for example 16:00 to 01:00): the hint says it is the next morning, and the hours land entirely on that day.
4. Select an empty past weekday and **Mark absent**. The cell shows Absent instead of None.
5. A day over the agent's daily limit shows in amber with the status "Over limit". Nothing stopped the clock.
6. **Earlier** goes to last week. Once a week has ended, **Approve week** appears. After approving, the cells are no longer links, and the owner sees **Unlock week**.
7. Settings, then History, lists every one of these changes with who made it.

## Permissions

1. Invite a **Manager**. They see Agents and Hours, but no hourly rate, no "Earned", no Pay form and no Change rate button.
2. Invite a **Team lead** and set them as team lead on one agent. In Hours they see only that agent. They cannot open Agents and never see pay.

## Automated checks

`npm test` runs 104 tests against the real migrations. New in this phase:

- An agent cannot read another agent's shifts, hours, pay rate or fix requests, or the management notes about themself.
- An agent can never insert, change or delete a time entry or their pay, correct their own day, or approve a week.
- A client viewer reads nothing from any agent, time or pay table.
- A team lead sees only their own agents' hours and never sees pay.
- A manager sees agents and hours but not pay; finance sees and sets pay.
- Clock in uses the server time, the business date in the company time zone, and the assigned client. One open shift per agent.
- Breaks are tracked by start and end and are unpaid. Clocking out ends an open break.
- A missed clock-out is flagged with zero hours, never filled in, and does not block the next day.
- A shift that starts on the 11th and ends after midnight counts entirely under the 11th.
- Every correction needs a note and stores who, before and after. An approved week cannot be changed by anyone until the owner unlocks it.
- Time zone conversion across daylight saving time, and the flags for over limit, missing, absent, not in and no clock-out.
