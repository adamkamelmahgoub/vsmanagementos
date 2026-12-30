import type { Agent, Basics, ShiftRow } from "@/lib/team";
import { isScheduled, shiftStarted } from "@/lib/team";

export type LiveStatus = { label: string; tone: "ok" | "warn" | "bad" | "idle" };

/** What an agent is doing right now, for the cards and lists. Always a dot plus this label. */
export function liveStatus(agent: Agent, shifts: ShiftRow[], basics: Basics): LiveStatus {
  if (agent.status !== "active") return { label: "Login off", tone: "idle" };
  const open = shifts.find((s) => s.agent_id === agent.id && s.clock_out === null);
  if (open) return open.on_break ? { label: "On break", tone: "warn" } : { label: "Working", tone: "ok" };
  const today = shifts.filter((s) => s.agent_id === agent.id && s.business_date === basics.today);
  if (today.length) return { label: "Clocked out", tone: "idle" };
  if (!agent.hasLoggedIn) return { label: "Invited", tone: "idle" };
  if (isScheduled(agent, basics.today) && shiftStarted(agent, basics)) return { label: "Not in", tone: "bad" };
  return { label: isScheduled(agent, basics.today) ? "Not started" : "Off today", tone: "idle" };
}

export const TONE_CLASS: Record<LiveStatus["tone"], string> = {
  ok: "status status-ok",
  warn: "status status-warn",
  bad: "status status-bad",
  idle: "status",
};
