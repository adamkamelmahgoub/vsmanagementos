# What to click to check phases 3 to 8

Before you start: apply the database changes (README, step 3) and set `CRON_SECRET` on Vercel.
Use a test agent you invite yourself. Nothing from the mock-ups is seeded.

## Phase 3: Payroll

1. **Agents > an agent > Edit > Pay.** Set an hourly rate. Change it again and leave "A new rate starts" on "Next pay period": the page shows the new rate waiting.
2. **Payroll.** The current period shows each agent's hours, rate and total as "To check". A period that has not ended cannot be approved.
3. Open a finished period (arrows at the top). Add a bonus and a deduction to an agent, then **Approve**. The line turns "Approved".
4. **Hours**, same dates: the shifts can no longer be edited ("Payroll for that period is approved").
5. **Mark paid**, choose a method and date. The agent gets the payslip by email and sees it under **Pay** in their app.
6. As the owner, an approved line that is not paid can be reopened. A paid one cannot.
7. **Bonus rules** (bottom of Payroll): add "top booker of the week" on a metric, and a per-unit rule. They appear on the lines that earn them.

## Phase 4: Metrics, Activity, agent numbers

1. **Metrics > New metric.** Make "Calls" (agent enters it, weekly target 100) and "Booked" for one client, then "Booking rate" as calculated: `booked / calls * 100`. A formula with a wrong short name is refused in plain words.
2. As the agent (assigned to that client), clock in. The **Today** tab shows + and - buttons for Calls and Booked. Tap fast: the count keeps up.
3. **Clock out** asks the agent to confirm the day's numbers first.
4. Agent **Results** tab: today, this week, this month, with progress against targets.
5. **Activity** as a manager: each agent's numbers today, who is idle (no entry for the idle limit in Settings while clocked in and not on break), and a correction box for managers.
6. Reorder and archive a metric on **Metrics**. Archived metrics keep their history.

## Phase 5: Clients, the public page, Reports

1. **Clients > New client.** Five setup steps appear. Tick them off.
2. Open the client: hours, shared metrics and health. Cost and profit show only to people who also have Payroll.
3. **Edit > Public page.** Give it an address (for example `usp`) and switch it on. Open `/r/usp` in a private window: results only, no login, no pay, cost or profit. Switch it off: the page says it is not available.
4. **Users > Invite**, role Client viewer, pick the client. Log in as them: they land on their client's results and cannot open anything else.
5. **Reports > New report.** A daily client report with your own email as the recipient, left on "When the day's shifts are closed and approved". **Preview**, then **Send now**. The send is listed underneath.
6. **Report on approval.** As an agent assigned to that client, clock in, log some numbers, clock out. As a manager open **Hours**: the shift is under "Shifts to approve". **Approve** it. The message says who the report was sent to, and it arrives within a minute. With two agents on the client, the report waits until both shifts are approved. An open shift or a missed clock-out cannot be approved. Changing an approved shift's times takes the approval away.
7. The owner's daily summary is made the same way (owner only) and is sent at a set time.

## Phase 6: Billing

1. Give the client a bill rate (**Clients > Edit**).
2. **Billing.** A finished period with hours shows "Ready to invoice". **Create invoice**: a draft with a line for the hours.
3. Add or change lines while it is a draft. **Download PDF.** **Send** emails it to the contact and locks it.
4. **Mark paid** or **Void**. Sent invoices cannot be edited or deleted.

## Phase 7: Sales and Hiring

1. **Sales > New deal.** Move it through the stages. **Won** creates the client and a commission for the seller at the percentage in Settings.
2. Log calls and meetings for the week under the pipeline. **Pay** a commission.
3. **Hiring > New candidate.** Move them through the stages. **Hire** asks for their work email and creates their agent login.

## Phase 8: Today and the daily summary

1. **Today** shows who is on now, hours today and this week, and "Needs you": missed clock-outs, correction requests, weeks and payroll waiting for approval, invoices to send, clients at risk, idle agents. Each item links to the screen that fixes it.
2. Cause one (clock an agent in, leave them, or ask for a correction as the agent) and reload Today.
3. **Reports**: switch the owner summary on with a send time a few minutes ahead. It arrives once, after that time.

## On a phone

Open the site on a phone (or narrow the browser to about 390 px). Management screens stack into one column with a menu button. Tables scroll sideways inside their card. The agent app has its tabs in a floating bar at the bottom, and the page ends above it.
