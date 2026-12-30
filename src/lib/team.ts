import "server-only";
import { cache } from "react";
import { getViewer } from "@/lib/auth";
import { loadSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { businessDate, isoWeekday, periodFor, type PayPeriodRule } from "@/lib/pay-period";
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
  if (opts.id) {
    agentsQ = agentsQ.eq("id", opts.id);
    profilesQ = profilesQ.eq("id", opts.id);
    assignQ = assignQ.eq("agent_id", opts.id);
    payQ = payQ.eq("agent_id", opts.id);
    rateQ = rateQ.eq("agent_id", opts.id);
  }
  const [agents, profiles, assigns, pay, rates, viewer] = await Promise.all([agentsQ, profilesQ, assignQ, payQ, rateQ, getViewer()]);
  // An unreadable list must never look like an empty team or an agent that does not exist.
  const failed = agents.error ?? profiles.error;
  if (failed) throw new Error(`Could not load agents: ${failed.message}`);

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

export async function loadAbsences(from: string, to: string, agentId?: string) {
  const supabase = await createClient();
  let q = supabase.from("absences").select("agent_id, business_date, note").gte("business_date", from).lte("business_date", to);
  if (agentId) q = q.eq("agent_id", agentId);
  const { data } = await q;
  return new Set((data ?? []).map((a) => `${a.agent_id}:${a.business_date}`));
}

export const isScheduled = (agent: Pick<Agent, "shiftDays">, date: string) => agent.shiftDays.includes(isoWeekday(date));

/** Has the agent's shift start time passed today? Without a set start time, never before the day ends. */
export const shiftStarted = (agent: Pick<Agent, "shiftStart">, basics: Basics) =>
  agent.shiftStart !== null && basics.nowTime >= agent.shiftStart;

export const currentPeriod = (basics: Basics) => periodFor(basics.today, basics.rule);

/** "13:30 to 22:00" */
export function shiftText(agent: Pick<Agent, "shiftStart" | "shiftEnd">): string | null {
  if (!agent.shiftStart && !agent.shiftEnd) return null;
  return `${agent.shiftStart ?? "?"} to ${agent.shiftEnd ?? "?"}`;
}
