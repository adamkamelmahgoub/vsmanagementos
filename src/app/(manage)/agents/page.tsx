import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { ClientSelect } from "@/components/client-select";
import { PageHeader } from "@/components/page-header";
import { Empty, Flash, Stat, Stats } from "@/components/ui";
import { requireArea } from "@/lib/auth";
import { liveStatus, TONE_CLASS } from "@/lib/live-status";
import { timeLeft, usualDay } from "@/lib/outlook";
import { addDays, isoWeekday } from "@/lib/pay-period";
import { currentPeriod, getBasics, loadAbsences, loadAgents, loadClientOptions, loadPay, loadShifts, type PayRow } from "@/lib/team";
import { dayLabel, hoursText, money, rangeLabel, toHours } from "@/lib/time";

export const metadata: Metadata = { title: "Agents" };

const TH = "px-3 pb-3 text-[13px] font-medium text-ink-2 whitespace-nowrap";
const TD = "border-t border-line px-3 py-3.5 align-middle whitespace-nowrap";

const wasPaid = (row: PayRow) => (row.status === "paid" ? `Paid${row.paid_on ? ` ${dayLabel(row.paid_on)}` : ""}` : "Not paid yet");

export default async function AgentsPage({ searchParams }: PageProps<"/agents">) {
  const viewer = await requireArea("agents");
  const query = await searchParams;
  const basics = await getBasics();
  const period = currentPeriod(basics);
  const weekStart = addDays(basics.today, 1 - isoWeekday(basics.today));
  const lastStart = addDays(period.start, -basics.rule.days);
  const canPay = viewer.can("payroll");
  const canEdit = viewer.can("agents", true);

  const [agents, thisCycle, lastCycle, absences, pay, lastPay, clients] = await Promise.all([
    loadAgents(),
    loadShifts(period.start, period.end),
    // Holds the start of this week and the days a usual day is worked out from.
    loadShifts(lastStart, addDays(period.start, -1)),
    loadAbsences(period.start, period.end),
    canPay ? loadPay(period.start) : null,
    canPay ? loadPay(lastStart) : null,
    canEdit ? loadClientOptions() : [],
  ]);
  const canAdd = viewer.can("users", true) || (canEdit && viewer.role !== "team_lead");

  const rows = agents.map((agent) => {
    const now = thisCycle.filter((s) => s.agent_id === agent.id);
    const before = lastCycle.filter((s) => s.agent_id === agent.id);
    const all = [...before, ...now];
    const since = (from: string) => all.filter((s) => s.business_date >= from).reduce((t, s) => t + s.worked_seconds, 0);
    const usual = usualDay(agent, all, basics.today);
    const left =
      timeLeft({ agent, shifts: now, usual, today: basics.today, end: period.end, isOff: (d) => absences.has(`${agent.id}:${d}`) });
    const earned = pay?.get(agent.id)?.total ?? 0;
    const last = lastPay?.get(agent.id);
    return {
      agent, status: liveStatus(agent, thisCycle, basics),
      today: since(basics.today), week: since(weekStart), cycle: since(period.start), earned,
      expected: agent.rate === null || left === null ? null : Math.round(earned + toHours(left) * agent.rate),
      last: last && (last.total !== 0 || last.status !== "to_check") ? last : null,
    };
  });

  const active = rows.filter((r) => r.agent.status === "active");
  const working = rows.filter((r) => r.status.label === "Working" || r.status.label === "On break").length;
  const notIn = rows.filter((r) => r.status.label === "Not in");
  const total = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + pick(r), 0);
  const unknown = active.filter((r) => r.expected === null).length;
  const owed = total((r) => (r.last && r.last.status !== "paid" ? r.last.total : 0));
  const paidLast = total((r) => (r.last?.status === "paid" ? r.last.total : 0));

  return (
    <>
      <PageHeader title="Agents" subtitle={`This cycle, ${rangeLabel(period.start, period.end)}`}>
        {canAdd ? <Link href="/users/invite?role=agent" className="btn btn-primary">Add agent</Link> : null}
      </PageHeader>
      <Flash params={query} />

      <Stats>
        <Stat
          label="Working now" value={working} unit={`of ${active.length}`}
          sub={notIn.length ? `Not in: ${notIn.slice(0, 2).map((r) => r.agent.name).join(", ")}${notIn.length > 2 ? ` and ${notIn.length - 2} more` : ""}` : "Nobody is late"}
        />
        <Stat label="Hours this cycle" value={hoursText(total((r) => r.cycle))} unit="h" sub={`${hoursText(total((r) => r.today))} h today, ${hoursText(total((r) => r.week))} h this week`} />
        {canPay ? (
          <>
            <Stat label="Earned so far" value={money(total((r) => r.earned))} unit="EGP" sub="What you owe for this cycle today" />
            <Stat
              label="Expected payout" value={money(total((r) => r.expected ?? r.earned))} unit="EGP"
              sub={`When it ends ${dayLabel(period.end)}${unknown ? `. Leaves out ${unknown} ${unknown === 1 ? "agent" : "agents"} with no rate or shift times` : ""}`}
            />
            <Stat label="Last cycle" value={money(owed > 0 ? owed : paidLast)} unit="EGP" sub={owed > 0 ? "Still to pay" : paidLast > 0 ? "All paid" : "Nothing to pay"} />
          </>
        ) : null}
      </Stats>

      {rows.length ? (
        <>
          <div className="glass hidden p-[22px] xl:block">
            <table className="w-full border-collapse text-[15px]">
              <thead>
                <tr className="text-left">
                  <th scope="col" className={`${TH} !pl-1`}>Agent</th>
                  <th scope="col" className={TH}>Client</th>
                  <th scope="col" className={`${TH} text-right`}>Today</th>
                  <th scope="col" className={`${TH} text-right`}>This week</th>
                  <th scope="col" className={`${TH} text-right`}>This cycle</th>
                  {canPay ? (
                    <>
                      <th scope="col" className={`${TH} text-right`}>Earned so far</th>
                      <th scope="col" className={`${TH} text-right`}>Expected</th>
                      <th scope="col" className={`${TH} !pr-1 text-right`}>Last cycle</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.agent.id}>
                    <td className={`${TD} !pl-1 !whitespace-normal`}>
                      <Link href={`/agents/${r.agent.id}`} className="flex items-center gap-3 text-ink no-underline hover:text-accent">
                        <Avatar name={r.agent.name} id={r.agent.id} />
                        <span className="min-w-0">
                          <span className="block font-semibold break-words">{r.agent.name}</span>
                          <span className={`${TONE_CLASS[r.status.tone]} !text-[13px]`}>{r.status.label}</span>
                        </span>
                      </Link>
                    </td>
                    <td className={`${TD} w-[190px]`}>
                      {canEdit ? <ClientSelect agent={r.agent} clientId={r.agent.clientId} clients={clients} back="/agents" /> : r.agent.clientName ?? "No client"}
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{hoursText(r.today)} h</td>
                    <td className={`${TD} text-right tabular-nums`}>{hoursText(r.week)} h</td>
                    <td className={`${TD} text-right font-semibold tabular-nums`}>{hoursText(r.cycle)} h</td>
                    {canPay ? (
                      <>
                        <td className={`${TD} text-right tabular-nums`}>
                          {r.agent.rate === null ? <Link href={`/agents/${r.agent.id}/edit#pay`}>Set rate</Link> : (
                            <>{money(r.earned)} EGP<span className="block text-[13px] text-ink-2">{money(r.agent.rate)} an hour</span></>
                          )}
                        </td>
                        <td className={`${TD} text-right font-semibold tabular-nums`}>{r.expected === null ? <span className="font-normal text-ink-2">Not known</span> : `${money(r.expected)} EGP`}</td>
                        <td className={`${TD} !pr-1 text-right tabular-nums`}>
                          {r.last ? <>{money(r.last.total)} EGP<span className="block text-[13px] text-ink-2">{wasPaid(r.last)}</span></> : <span className="text-ink-2">None</span>}
                        </td>
                      </>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-[18px] xl:hidden">
            {rows.map((r) => (
              <div key={r.agent.id} className="glass flex min-w-0 flex-col gap-4 p-[22px]">
                <Link href={`/agents/${r.agent.id}`} className="flex w-full items-center gap-3 text-ink no-underline hover:text-ink">
                  <Avatar name={r.agent.name} id={r.agent.id} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-semibold tracking-[-0.01em] break-words">{r.agent.name}</span>
                    <span className={`${TONE_CLASS[r.status.tone]} !text-[13px]`}>{r.status.label}</span>
                  </span>
                  <span className="text-sm font-medium text-accent">Open</span>
                </Link>
                {canEdit ? <ClientSelect agent={r.agent} clientId={r.agent.clientId} clients={clients} back="/agents" />
                  : <span className="text-[15px] text-ink-2">{r.agent.clientName ?? "No client"}</span>}
                <dl className="tile m-0 grid grid-cols-3 gap-3 px-4 py-3">
                  {([["Today", r.today], ["This week", r.week], ["This cycle", r.cycle]] as const).map(([label, seconds]) => (
                    <div key={label}><dt className="text-[13px] text-ink-2">{label}</dt><dd className="m-0 text-lg font-semibold">{hoursText(seconds)} h</dd></div>
                  ))}
                </dl>
                {canPay ? (
                  <dl className="m-0 flex flex-col gap-2 px-1 text-[15px]">
                    <div className="flex justify-between gap-3"><dt className="text-ink-2">Earned so far</dt><dd className="m-0 text-right font-semibold">{r.agent.rate === null ? <Link href={`/agents/${r.agent.id}/edit#pay`}>Set rate</Link> : `${money(r.earned)} EGP`}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-2">Expected this cycle</dt><dd className="m-0 text-right font-semibold">{r.expected === null ? "Not known" : `${money(r.expected)} EGP`}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-2">Last cycle</dt><dd className="m-0 text-right font-semibold">{r.last ? <>{money(r.last.total)} EGP<span className="block text-[13px] font-normal text-ink-2">{wasPaid(r.last)}</span></> : "None"}</dd></div>
                  </dl>
                ) : null}
              </div>
            ))}
          </div>
          {canPay ? (
            <div className="hint px-1.5">
              Expected is what they have earned plus their remaining shift days this cycle, leaving out days marked off. Extra shifts count too. A day counts as its shift length, or their average day when no shift times are set.
            </div>
          ) : null}
        </>
      ) : (
        <div className="glass p-[22px]"><Empty>No agents yet.{canAdd ? " Add your first agent to give them a login for the agent app." : ""}</Empty></div>
      )}
    </>
  );
}
