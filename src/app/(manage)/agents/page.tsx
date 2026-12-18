import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { liveStatus, TONE_CLASS } from "@/lib/live-status";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { currentPeriod, getBasics, loadAgents, loadShifts } from "@/lib/team";
import { hoursText, money, toHours } from "@/lib/time";

export const metadata: Metadata = { title: "Agents" };

export default async function AgentsPage() {
  const viewer = await requireArea("agents");
  const basics = await getBasics();
  const period = currentPeriod(basics);
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const from = weekStart < period.start ? weekStart : period.start;

  const [agents, shifts] = await Promise.all([loadAgents(), loadShifts(from, period.end)]);
  const canAdd = viewer.can("users", true) || (viewer.can("agents", true) && viewer.role !== "team_lead");

  const rows = agents.map((a) => {
    const mine = shifts.filter((s) => s.agent_id === a.id);
    const sum = (list: typeof mine) => list.reduce((t, s) => t + s.worked_seconds, 0);
    const periodSeconds = sum(mine.filter((s) => s.business_date >= period.start));
    const weekSeconds = sum(mine.filter((s) => s.business_date >= weekStart && s.business_date <= addDays(weekStart, 6)));
    const capacity = a.status === "active" ? a.limitHours * a.shiftDays.length : 0;
    return {
      agent: a,
      status: liveStatus(a, shifts, basics),
      periodSeconds,
      todaySeconds: sum(mine.filter((s) => s.business_date === basics.today)),
      spare: Math.max(0, capacity - toHours(weekSeconds)),
      capacity,
    };
  });

  const active = rows.filter((r) => r.agent.status === "active");
  const working = rows.filter((r) => r.status.label === "Working" || r.status.label === "On break").length;
  const notIn = rows.filter((r) => r.status.label === "Not in");
  // Spare hours: time each agent could still work this week within their own daily limit and shift days.
  const spare = active.reduce((t, r) => t + r.spare, 0);
  const short = active.filter((r) => r.agent.limitHours < basics.defaultLimit).sort((x, y) => x.agent.limitHours - y.agent.limitHours)[0];

  return (
    <>
      <PageHeader title="Agents" subtitle={`${active.length} on the team`}>
        {canAdd ? <Link href="/users/invite?role=agent" className="btn btn-primary">Add agent</Link> : null}
      </PageHeader>

      <div className="glass grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] p-2">
        <div className="px-5 py-4">
          <div className="text-sm text-ink-2">Spare hours this week</div>
          <div className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">{Math.round(spare)}</div>
          <div className="mt-0.5 text-[13px] text-ink-2">
            {short ? `${short.agent.name} works ${short.agent.limitHours} hour days` : "Within daily limits and shift days"}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-sm text-ink-2">Working now</div>
          <div className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">
            {working}<span className="text-[17px] font-medium text-ink-2"> of {active.length}</span>
          </div>
          <div className="mt-0.5 text-[13px] text-ink-2">{notIn.length ? `${notIn.length} not in` : "Nobody is late"}</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-sm text-ink-2">Not in</div>
          <div className="mt-1 text-[26px] font-semibold tracking-[-0.02em] break-words">{notIn[0]?.agent.name ?? "Nobody"}</div>
          <div className="mt-0.5 text-[13px] text-ink-2">
            {notIn.length > 1 ? `and ${notIn.length - 1} more` : notIn.length ? `Shift started at ${notIn[0].agent.shiftStart}` : "Everyone scheduled is in"}
          </div>
        </div>
      </div>

      {rows.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(290px,100%),1fr))] gap-[18px]">
          {rows.map(({ agent: a, status, periodSeconds, todaySeconds }) => (
            <Link key={a.id} href={`/agents/${a.id}`} className="glass flex flex-col gap-[18px] p-[22px] text-ink no-underline transition-transform hover:-translate-y-0.5 hover:text-ink">
              <span className="flex w-full items-center gap-3">
                <Avatar name={a.name} id={a.id} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-semibold tracking-[-0.01em] break-words">{a.name}</span>
                  <span className="block text-sm text-ink-2">{a.clientName ?? "No client yet"}</span>
                </span>
                <span className={`${TONE_CLASS[status.tone]} !text-[13px] font-medium`}>{status.label}</span>
              </span>
              <span className="tile flex w-full justify-between gap-3 px-4 py-3 text-[13px] text-ink-2">
                <span>Hours<br /><span className="text-lg font-semibold text-ink">{hoursText(periodSeconds)}</span></span>
                <span>Today<br /><span className="text-lg font-semibold text-ink">{hoursText(todaySeconds)}</span></span>
                {a.payVisible ? (
                  <span>Earned<br /><span className="text-lg font-semibold text-ink">{a.rate === null ? "No rate" : money(toHours(periodSeconds) * a.rate)}</span></span>
                ) : null}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="glass p-[22px]">
          <div className="tile px-4 py-3.5 text-[15px] text-ink-3">
            No agents yet.{canAdd ? " Add your first agent to give them a login for the agent app." : ""}
          </div>
        </div>
      )}
    </>
  );
}
