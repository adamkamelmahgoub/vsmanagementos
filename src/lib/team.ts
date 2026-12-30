import "server-only";
import { cache } from "react";
import { getViewer } from "@/lib/auth";
import { loadSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { addDays, businessDate, periodFor, type PayPeriodRule } from "@/lib/pay-period";
import { shiftOn, type ShiftChange } from "@/lib/schedule";
import { clockTime, shortTime } from "@/lib/time";
import type { Status } from "@/lib/permissions";

export type Basics = {
  timeZone: string;
  rule: PayPeriodRule;
  defaultLimit: number;
  idleMinutes: number;
  today: string;
  /** Wall-clock time now in the company time zone, "13:30". */
  nowTime: string;
  /** The moment this request was served, in milliseconds. */
  nowMs: number;
};

/** Company settings every screen needs, read once per request. */
export const getBasics = cache(async (): Promise<Basics> => {
  const data = (await loadSession())?.basics ?? null;
  const timeZone = data?.timezone ?? "Africa/Cairo";
  const now = new Date();
  return {
    timeZone,
    rule: data
      ? { anchor: data.pay_period_anchor, days: data.pay_period_days, workdays: data.workdays }
      : { anchor: "2026-12-15", days: 14, workdays: [1, 2, 3, 4, 5] },
    defaultLimit: Number(data?.default_daily_limit_hours ?? 8),
    idleMinutes: Number(data?.idle_minutes ?? 30),
    today: businessDate(now, timeZone),
    nowTime: clockTime(now, timeZone),
    nowMs: now.getTime(),
  };
});

export type Agent = {
  id: string;
  name: string;
  email: string;
  status: Status;
  /** False until they have logged in for the first time. */
  hasLoggedIn: boolean;
  phone: string | null;
  limitHours: number;
  ownLimit: number | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  shiftDays: number[];
  /** One-day changes to the usual shift, by date. Read through shiftOn(). */
  changes: Record<string, ShiftChange>;
  teamLeadId: string | null;
  clientId: string | null;
  clientName: string | null;
  /** null when the viewer may not see pay. */
  rate: number | null;
  /** A rate change that is waiting for the next pay period. */
  nextRate: number | null;
  nextRateFrom: string | null;
  payoutMethod: string | null;
  payVisible: boolean;
};

/** Every agent the viewer may see (row level security decides), with client and pay where allowed. */
export async function loadAgents(opts: { id?: string; includeRemoved?: boolean } = {}): Promise<Agent[]> {
  const supabase = await createClient();
  const basics = await getBasics();
  let agentsQ = supabase.from("agents").select("id, phone, daily_limit_hours, shift_start, shift_end, shift_days, team_lead_id");
  let profilesQ = supabase.from("profiles").select("id, full_name, email, status, first_login_at").eq("role", "agent");
  let assignQ = supabase.from("assignments").select("agent_id, client_id, clients(name)").is("ended_on", null);
  let payQ = supabase.from("agent_pay").select("agent_id, payout_method");
  let rateQ = supabase.from("agent_rate_now").select("agent_id, hourly_rate_egp, next_rate_egp, next_from");
  let changesQ = supabase.from("shift_changes").select("agent_id, business_date, is_off, starts, ends, note").gte("business_date", addDays(basics.today, -90));
  if (opts.id) {
    changesQ = changesQ.eq("agent_id", opts.id);
    agentsQ = agentsQ.eq("id", opts.id);
    profilesQ = profilesQ.eq("id", opts.id);
    assignQ = assignQ.eq("agent_id", opts.id);
    payQ = payQ.eq("agent_id", opts.id);
    rateQ = rateQ.eq("agent_id", opts.id);
  }
  const [agents, profiles, assigns, pay, rates, planned, viewer] = await Promise.all([agentsQ, profilesQ, assignQ, payQ, rateQ, changesQ, getViewer()]);
  // An unreadable list must never look like an empty team or an agent that does not exist.
  const failed = agents.error ?? profiles.error;
  if (failed) throw new Error(`Could not load agents: ${failed.message}`);

  // A database without the schedule yet (PGRST205) simply has no one-day changes.
  if (planned.error && planned.error.code !== "PGRST205") throw new Error(`Could not load shifts: ${planned.error.message}`);
  const changesOf = new Map<string, Record<string, ShiftChange>>();
  for (const c of planned.data ?? []) {
    const mine = changesOf.get(c.agent_id) ?? {};
    mine[c.business_date] = { off: c.is_off, start: shortTime(c.starts), end: shortTime(c.ends), note: c.note };
    changesOf.set(c.agent_id, mine);
  }

  const profileById = new Map((profiles.data ?? []).map((p) => [p.id, p]));
  const assignById = new Map((assigns.data ?? []).map((a) => [a.agent_id, a]));
  const payById = new Map((pay.data ?? []).map((p) => [p.agent_id, p]));
  const rateById = new Map((rates.data ?? []).map((r) => [r.agent_id, r]));
  const payVisible = viewer?.can("payroll") ?? false;

  return (agents.data ?? [])
    .flatMap((a) => {
      const p = profileById.get(a.id);
      if (!p || (!opts.includeRemoved && p.status === "removed")) return [];
      const asg = assignById.get(a.id);
      const client = asg?.clients as { name: string } | { name: string }[] | null | undefined;
      const money = payById.get(a.id);
      const rate = rateById.get(a.id);
      return [{
        id: a.id,
        name: p.full_name,
        email: p.email,
        status: p.status as Status,
        hasLoggedIn: p.first_login_at !== null,
        phone: a.phone,
        limitHours: Number(a.daily_limit_hours ?? basics.defaultLimit),
        ownLimit: a.daily_limit_hours === null ? null : Number(a.daily_limit_hours),
        shiftStart: shortTime(a.shift_start),
        shiftEnd: shortTime(a.shift_end),
        shiftDays: a.shift_days ?? [],
        changes: changesOf.get(a.id) ?? {},
        teamLeadId: a.team_lead_id,
        clientId: asg?.client_id ?? null,
        clientName: (Array.isArray(client) ? client[0]?.name : client?.name) ?? null,
        rate: rate?.hourly_rate_egp == null ? null : Number(rate.hourly_rate_egp),
        nextRate: rate?.next_rate_egp == null ? null : Number(rate.next_rate_egp),
        nextRateFrom: rate?.next_from ?? null,
        payoutMethod: money?.payout_method ?? null,
        payVisible,
      } satisfies Agent];
    })
    .sort((x, y) => x.name.localeCompare(y.name));
}

export type ShiftRow = {
  id: string;
  agent_id: string;
  client_id: string | null;
  business_date: string;
  clock_in: string;
  clock_out: string | null;
  missed_clock_out: boolean;
  source: "clock" | "manual";
  break_seconds: number;
  on_break: boolean;
  worked_seconds: number;
  /** Set when a manager has approved the shift. Missing on a database that predates shift approval. */
  approved_at?: string | null;
};

export async function loadShifts(from: string, to: string, agentId?: string): Promise<ShiftRow[]> {
  const supabase = await createClient();
  let q = supabase.from("shift_hours").select("*").gte("business_date", from).lte("business_date", to).order("clock_in");
  if (agentId) q = q.eq("agent_id", agentId);
  const { data } = await q;
  return (data ?? []).map((s) => ({
    ...s, break_seconds: Number(s.break_seconds), worked_seconds: Number(s.worked_seconds),
  })) as ShiftRow[];
}

export type PayRow = {
  agent_id: string; status: "to_check" | "approved" | "paid"; total: number; bonus: number; deduction: number; paid_on: string | null;
};

/** Everyone's pay for the period a date falls in, worked out by the database exactly as Payroll shows it. */
export async function loadPay(date: string): Promise<Map<string, PayRow>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payroll_overview", { p_start: date });
  if (error) throw new Error(`Could not load pay: ${error.message}`);
  type Raw = { agent_id: string; status: PayRow["status"]; total_egp: number; bonus_egp: number; deduction_egp: number; paid_on: string | null };
  return new Map(((data ?? []) as Raw[]).map((r) => [r.agent_id, {
    agent_id: r.agent_id, status: r.status, total: Number(r.total_egp), bonus: Number(r.bonus_egp), deduction: Number(r.deduction_egp), paid_on: r.paid_on,
  }]));
}

/** Clients an agent can be put on. */
export async function loadClientOptions(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("id, name").eq("is_active", true).order("name");
  return data ?? [];
}

export async function loadAbsences(from: string, to: string, agentId?: string) {
  const supabase = await createClient();
  let q = supabase.from("absences").select("agent_id, business_date, note").gte("business_date", from).lte("business_date", to);
  if (agentId) q = q.eq("agent_id", agentId);
  const { data } = await q;
  return new Set((data ?? []).map((a) => `${a.agent_id}:${a.business_date}`));
}

export const isScheduled = (agent: Agent, date: string) => shiftOn(agent, date) !== null;

/** Has the agent's shift start time passed today? Without a set start time, never before the day ends. */
export function shiftStarted(agent: Agent, basics: Basics): boolean {
  const start = shiftOn(agent, basics.today)?.start;
  return !!start && basics.nowTime >= start;
}

export const currentPeriod = (basics: Basics) => periodFor(basics.today, basics.rule);

/** "13:30 to 22:00" */
export function shiftText(agent: Pick<Agent, "shiftStart" | "shiftEnd">): string | null {
  if (!agent.shiftStart && !agent.shiftEnd) return null;
  return `${agent.shiftStart ?? "?"} to ${agent.shiftEnd ?? "?"}`;
}
