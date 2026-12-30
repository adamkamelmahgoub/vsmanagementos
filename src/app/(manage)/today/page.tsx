import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Empty, Panel, Stat, Stats } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { shiftOn } from "@/lib/schedule";
import { liveStatus } from "@/lib/live-status";
import { formatValue, metricValues } from "@/lib/metric-math";
import { loadMetrics, loadSums } from "@/lib/metrics";
import { addDays, isoWeekday, periodFor, workdayNumber } from "@/lib/pay-period";
import { createClient } from "@/lib/supabase/server";
import { getBasics, loadAgents, loadShifts } from "@/lib/team";
import { clockTime, dayLabel, dayShort, hoursText, money, rangeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Today" };

type Need = { text: string; detail?: string; href: string; action: string; tone: "bad" | "warn" };
type PayLine = { agent_id: string; status: string; seconds: number; total_egp: number; rate_egp: number };
const none = Promise.resolve({ data: null });

export default async function TodayPage() {
  const viewer = await requireStaff();
  const basics = await getBasics();
  const tz = basics.timeZone;
  const now = new Date();
  const hour = Number(clockTime(now, tz).slice(0, 2));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now);

  const period = periodFor(basics.today, basics.rule);
  const last = periodFor(addDays(period.start, -1), basics.rule);
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const lastWeek = addDays(weekStart, -7);
  const from = [period.start, lastWeek].sort()[0];

  const sees = { team: viewer.can("agents") || viewer.can("hours") || viewer.can("activity"), hours: viewer.can("hours"), pay: viewer.can("payroll"),
    billing: viewer.can("billing"), sales: viewer.can("sales"), activity: viewer.can("activity"), metrics: viewer.can("metrics") || viewer.can("activity") || viewer.can("clients") };
  const supabase = await createClient();

  // Everything the screen needs, asked for at the same time. Row level security trims each answer to what this person may see.
  const [agents, shifts, { data: fixes }, { data: weekLock }, { data: payNow }, { data: payLast }, { data: lastInvoices }, { data: overdue },
    { data: lastMoney }, { data: owed }, metrics, sums, { data: lastEntries }, { data: clientRows }] = await Promise.all([
    sees.team ? loadAgents() : Promise.resolve([]),
    sees.team ? loadShifts(addDays(from, -1), basics.today) : Promise.resolve([]),
    sees.hours ? supabase.from("time_corrections").select("id").eq("status", "pending") : none,
    sees.hours ? supabase.from("approved_weeks").select("week_start").eq("week_start", lastWeek).maybeSingle() : none,
    sees.pay ? supabase.rpc("payroll_overview", { p_start: period.start }) : none,
    sees.pay ? supabase.rpc("payroll_overview", { p_start: last.start }) : none,
    sees.billing ? supabase.from("invoices").select("client_id, status").eq("period_start", last.start).neq("status", "void") : none,
    sees.billing ? supabase.from("invoices").select("id").eq("status", "sent").lt("due_on", basics.today) : none,
    sees.billing ? supabase.rpc("client_money", { p_from: last.start, p_to: last.end }) : none,
    sees.sales ? supabase.from("commissions").select("amount_usd").eq("is_paid", false) : none,
    sees.metrics ? loadMetrics() : Promise.resolve([]),
    sees.metrics ? loadSums(basics.today, basics.today, { byDay: false, byAgent: false }) : Promise.resolve([]),
    sees.activity ? supabase.rpc("last_entries", { p_date: basics.today }) : none,
    sees.team ? supabase.from("clients").select("id, name") : none,
  ]);
  const clientName = new Map(((clientRows ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));

  const active = agents.filter((a) => a.status === "active");
  const statusOf = new Map(active.map((a) => [a.id, liveStatus(a, shifts, basics)]));
  const working = active.filter((a) => ["Working", "On break"].includes(statusOf.get(a.id)!.label));
  const notIn = active.filter((a) => statusOf.get(a.id)!.label === "Not in");
  const sum = (list: typeof shifts) => list.reduce((t, s) => t + s.worked_seconds, 0);
  const periodShifts = shifts.filter((s) => s.business_date >= period.start);
  const day = workdayNumber(basics.today, basics.rule);
  const payLines = ((payNow ?? []) as PayLine[]);
  const todayValues = metricValues(metrics, sums);
  const headline = metrics.filter((m) => m.show_today).slice(0, 2);

  // Needs you: each line comes from a rule over the live data, most urgent first.
  const needs: Need[] = [];
  const missed = shifts.filter((s) => s.missed_clock_out);
  if (sees.hours && missed.length) needs.push({ tone: "bad", text: `${missed.length} missed clock-out${missed.length === 1 ? "" : "s"} to correct`, detail: "Those days count as zero hours until the real times are entered.", href: `/hours?week=${addDays(missed[0].business_date, 1 - isoWeekday(missed[0].business_date))}`, action: "Open" });
  if (notIn.length) needs.push({ tone: "bad", text: `${notIn.map((a) => a.name.split(" ")[0]).join(", ")} ${notIn.length === 1 ? "has" : "have"} not clocked in`, detail: `Shift started at ${shiftOn(notIn[0], basics.today)?.start}.`, href: viewer.can("agents") ? "/agents" : "/hours", action: "Open" });
  const toApprove = shifts.filter((s) => s.clock_out && !s.missed_clock_out && s.approved_at === null);
  if (sees.hours && toApprove.length) needs.push({ tone: "warn", text: `${toApprove.length} closed shift${toApprove.length === 1 ? "" : "s"} to approve`, detail: "Client reports go out once the day's shifts are approved.", href: "/hours", action: "Approve" });
  if (sees.hours && (fixes ?? []).length) needs.push({ tone: "warn", text: `${fixes!.length} fix request${fixes!.length === 1 ? "" : "s"} from agents`, href: "/hours", action: "Review" });
  if (sees.activity) {
    const lastAt = new Map(((lastEntries ?? []) as { agent_id: string; last_at: string }[]).map((r) => [r.agent_id, Date.parse(r.last_at)]));
    const tracked = new Set(metrics.filter((m) => m.fill === "agent").map((m) => m.client_id ?? "company"));
    const idle = working.filter((a) => {
      const open = shifts.find((s) => s.agent_id === a.id && s.clock_out === null);
      if (!open || open.on_break || !(tracked.has("company") || (a.clientId && tracked.has(a.clientId)))) return false;
      return (now.getTime() - Math.max(lastAt.get(a.id) ?? 0, Date.parse(open.clock_in))) / 60000 >= basics.idleMinutes;
    });
    if (idle.length) needs.push({ tone: "warn", text: `${idle.map((a) => a.name.split(" ")[0]).join(", ")} ${idle.length === 1 ? "has" : "have"} logged nothing for ${basics.idleMinutes} minutes or more`, href: "/activity", action: "Open" });
  }
  if (sees.hours && viewer.can("hours", true) && ["owner", "manager"].includes(viewer.role) && !weekLock && shifts.some((s) => s.business_date >= lastWeek && s.business_date < weekStart)) {
    needs.push({ tone: "warn", text: "Last week's hours are not approved yet", detail: `Week of ${dayLabel(lastWeek)}.`, href: `/hours?week=${lastWeek}`, action: "Review" });
  }
  if (sees.pay) {
    const lines = (payLast ?? []) as PayLine[];
    const toCheck = lines.filter((l) => l.status === "to_check" && Number(l.seconds) > 0).length;
    const toPay = lines.filter((l) => l.status === "approved").length;
    const noRate = payLines.filter((l) => Number(l.seconds) > 0 && !Number(l.rate_egp)).length;
    if (toCheck) needs.push({ tone: "warn", text: `Payroll for ${rangeLabel(last.start, last.end)} is waiting: ${toCheck} to approve`, href: `/payroll?period=${last.start}`, action: "Payroll" });
    if (toPay) needs.push({ tone: "warn", text: `${toPay} approved payroll line${toPay === 1 ? "" : "s"} to pay`, href: `/payroll?period=${last.start}`, action: "Payroll" });
    if (noRate) needs.push({ tone: "warn", text: `${noRate} agent${noRate === 1 ? " has" : "s have"} hours but no hourly rate`, href: "/payroll", action: "Payroll" });
  }
  if (sees.billing) {
    const invoiced = new Set(((lastInvoices ?? []) as { client_id: string; status: string }[]).filter((i) => i.status !== "draft").map((i) => i.client_id));
    const unbilled = ((lastMoney ?? []) as { client_id: string; seconds: number }[]).filter((m) => Number(m.seconds) > 0 && !invoiced.has(m.client_id)).length;
    if ((overdue ?? []).length) needs.push({ tone: "bad", text: `${overdue!.length} invoice${overdue!.length === 1 ? " is" : "s are"} overdue`, href: "/billing", action: "Open" });
    if (unbilled) needs.push({ tone: "warn", text: `${unbilled} client${unbilled === 1 ? "" : "s"} not invoiced for ${rangeLabel(last.start, last.end)}`, href: `/billing?period=${last.start}`, action: "Billing" });
  }
  if (sees.sales && (owed ?? []).length) {
    needs.push({ tone: "warn", text: `$${money((owed ?? []).reduce((t, c) => t + Number(c.amount_usd), 0))} commission owed to callers`, href: "/sales", action: "Open" });
  }

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    .filter((d) => basics.rule.workdays.includes(isoWeekday(d)) || shifts.some((s) => s.business_date === d));
  const perDay = weekDays.map((d) => ({ d, seconds: sum(shifts.filter((s) => s.business_date === d)) }));
  const peak = Math.max(1, ...perDay.map((x) => x.seconds));
  const byClient = [...periodShifts.reduce((m, s) => {
    const name = s.client_id ? clientName.get(s.client_id) ?? "Client" : "No client";
    return m.set(name, (m.get(name) ?? 0) + s.worked_seconds);
  }, new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const clientPeak = Math.max(1, ...byClient.map(([, v]) => v));

  return (
    <>
      <PageHeader title={`${greeting}, ${viewer.name.split(" ")[0]}`} subtitle={date} />

      {sees.team ? (
        <Stats>
          <Stat label="Working now" value={working.length} unit={`of ${active.length}`} sub={notIn.length ? `${notIn.length} not in` : "Nobody is late"} />
          {headline.map((m) => <Stat key={m.id} label={`${m.name} today`} value={formatValue(m.kind, todayValues.get(m.id))} sub={m.target_day ? `Target ${formatValue(m.kind, m.target_day)}` : undefined} />)}
          <Stat label="Hours this period" value={hoursText(sum(periodShifts))} sub={day.day ? `Day ${day.day} of ${day.of}` : rangeLabel(period.start, period.end)} />
          {sees.pay ? <Stat label="Payroll so far" value={money(payLines.reduce((t, l) => t + Number(l.total_egp), 0))} unit="EGP" sub={`Ends ${dayLabel(period.end)}`} /> : null}
        </Stats>
      ) : null}

      <Panel title="Needs you">
        {needs.map((n, i) => (
          <div key={i} className="tile flex flex-wrap items-center gap-3.5 px-4 py-3.5">
            <div className="min-w-0 flex-[3_1_240px]">
              <div className={`status ${n.tone === "bad" ? "status-bad" : "status-warn"} !items-start !whitespace-normal !text-[15px] font-semibold !text-ink before:mt-[7px]`}>{n.text}</div>
              {n.detail ? <div className="mt-0.5 pl-[17px] text-sm leading-[1.4] text-ink-2">{n.detail}</div> : null}
            </div>
            <Link href={n.href} className="btn btn-secondary btn-sm flex-none">{n.action}</Link>
          </div>
        ))}
        {!needs.length ? <Empty>Nothing needs you right now.</Empty> : null}
      </Panel>

      {sees.team ? (
        <div className="flex flex-wrap items-start gap-[18px]">
          <Panel title="Team hours this week" className="flex-[3_1_380px]">
            <div className="flex h-[190px] items-end gap-2.5 px-1 pt-2" role="img" aria-label={`Hours per day this week: ${perDay.map((x) => `${dayShort(x.d)} ${hoursText(x.seconds)}`).join(", ")}`}>
              {perDay.map((x) => (
                <div key={x.d} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                  <div className="text-[13px] font-semibold tabular-nums">{x.seconds ? hoursText(x.seconds) : ""}</div>
                  <div className={`w-full max-w-[56px] rounded-[10px] ${x.d === basics.today ? "bg-accent" : "bg-[rgba(79,59,224,.32)]"}`} style={{ height: `${Math.max(x.seconds ? 4 : 1, (x.seconds / peak) * 100)}%` }} />
                  <div className={`text-[13px] whitespace-nowrap ${x.d === basics.today ? "font-semibold text-ink" : "text-ink-2"}`}>{dayShort(x.d)}</div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Live now" className="flex-[2_1_300px]">
            {working.map((a) => {
              const open = shifts.find((s) => s.agent_id === a.id && s.clock_out === null);
              const st = statusOf.get(a.id)!;
              return (
                <div key={a.id} className="tile flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold break-words">{viewer.can("agents") ? <Link href={`/agents/${a.id}`} className="no-underline">{a.name}</Link> : a.name}</div>
                    <div className="text-sm text-ink-2 break-words">{a.clientName ?? "No client"}{open ? `, since ${clockTime(open.clock_in, tz)}` : ""}</div>
                  </div>
                  <span className={`status ${st.tone === "warn" ? "status-warn" : "status-ok"} flex-none`}>{st.label}</span>
                </div>
              );
            })}
            {!working.length ? <Empty>Nobody is clocked in right now.</Empty> : null}
          </Panel>

          <Panel title="Hours by client, this period" className="flex-[1_1_100%]">
            {byClient.map(([name, seconds]) => (
              <div key={name} className="tile flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
                <div className="min-w-0 flex-[1_1_160px] text-[15px] font-semibold break-words">{name}</div>
                <div className="h-2.5 min-w-[80px] flex-[3_1_200px] overflow-hidden rounded-full bg-[rgba(20,20,43,.08)]" aria-hidden="true">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${(seconds / clientPeak) * 100}%` }} />
                </div>
                <div className="w-[70px] flex-none text-right text-[15px] font-semibold tabular-nums">{hoursText(seconds)} h</div>
              </div>
            ))}
            {!byClient.length ? <Empty>No hours yet this period.</Empty> : null}
          </Panel>
        </div>
      ) : null}
    </>
  );
}
