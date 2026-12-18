-- Shift approval, and reports that send themselves when a client's day is approved.
--
--   * A manager approves a closed shift. An open shift, or one with a missed clock-out,
--     cannot be approved: the times have to be right first.
--   * Changing an approved shift's times or client takes the approval away again.
--   * A report can be sent "on approval": it goes out as soon as every shift worked for
--     that client on that day is closed and approved.

alter table public.shifts
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles (id),
  add constraint shifts_approved_closed check (approved_at is null or (clock_out is not null and not missed_clock_out));
create index shifts_unapproved_idx on public.shifts (business_date) where approved_at is null;

create function app.shifts_approval_reset() returns trigger
language plpgsql set search_path = '' as $fn$
begin
  if new.approved_at is not distinct from old.approved_at
     and (new.clock_in, new.clock_out, new.client_id, new.missed_clock_out, new.business_date)
         is distinct from (old.clock_in, old.clock_out, old.client_id, old.missed_clock_out, old.business_date) then
    new.approved_at := null;
    new.approved_by := null;
  end if;
  return new;
end;
$fn$;
create trigger approval_reset before update on public.shifts
  for each row execute function app.shifts_approval_reset();

create or replace view public.shift_hours with (security_invoker = true) as
select
  s.id, s.agent_id, s.client_id, s.business_date, s.clock_in, s.clock_out,
  s.missed_clock_out, s.source,
  b.break_seconds,
  b.on_break,
  greatest(0, extract(epoch from coalesce(s.clock_out, now()) - s.clock_in) - b.break_seconds)::numeric as worked_seconds,
  s.approved_at, s.approved_by
from public.shifts s
cross join lateral (
  select coalesce(sum(extract(epoch from coalesce(k.ended_at, now()) - k.started_at)), 0)::numeric as break_seconds,
         coalesce(bool_or(k.ended_at is null), false) as on_break
  from public.breaks k where k.shift_id = s.id
) b;

-- Shifts for a client on a day that still stand between the client and its report.
create function app.shifts_waiting(p_client uuid, p_date date) returns integer
language sql stable security definer set search_path = '' as $fn$
  select count(*)::integer from public.shifts s
  where s.client_id = p_client and s.business_date = p_date and s.approved_at is null;
$fn$;

-- Approves one closed shift. Returns the client and day it belongs to and how many of
-- that client's shifts for the day are still waiting, so the caller knows whether the
-- day is complete.
create function public.approve_shift(p_shift uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_shift public.shifts;
begin
  if app.my_role() not in ('owner', 'manager') or not app.can('hours', true) then
    raise exception 'Only a manager can approve shifts';
  end if;
  select * into v_shift from public.shifts s where s.id = p_shift for update;
  if not found then raise exception 'That shift no longer exists'; end if;
  if v_shift.clock_out is null then raise exception 'This shift is still open. It can be approved after clock out'; end if;
  if v_shift.missed_clock_out then raise exception 'This shift has a missed clock-out. Enter the real times first'; end if;
  if v_shift.approved_at is null then
    update public.shifts set approved_at = now(), approved_by = auth.uid() where id = p_shift;
  end if;
  return jsonb_build_object(
    'client_id', v_shift.client_id,
    'business_date', v_shift.business_date,
    'waiting', case when v_shift.client_id is null then 0 else app.shifts_waiting(v_shift.client_id, v_shift.business_date) end);
end;
$fn$;

-- When a report is sent: at its set time, or when the client's day is approved.
alter table public.report_schedules
  add column send_on text not null default 'time' check (send_on in ('time', 'approval')),
  add constraint report_schedules_approval_client check (send_on = 'time' or kind = 'client_daily');
grant insert (send_on) on public.report_schedules to authenticated;
grant update (send_on) on public.report_schedules to authenticated;

revoke all on function public.approve_shift(uuid) from public, anon;
grant execute on function public.approve_shift(uuid) to authenticated;
revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
