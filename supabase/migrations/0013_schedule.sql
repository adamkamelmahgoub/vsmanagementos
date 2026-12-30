-- One-day changes to an agent's usual shift: an extra shift, different times, or a shift taken away.
-- The usual shift (days and times) stays on the agent. A row here wins for its date.
create table public.shift_changes (
  agent_id      uuid not null references public.agents (id) on delete restrict,
  business_date date not null,
  is_off        boolean not null default false,
  starts        time,
  ends          time,
  note          text check (length(note) <= 200),
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  primary key (agent_id, business_date),
  -- Off has no times; a shift has both. An end before the start means it finishes after midnight.
  check ((is_off and starts is null and ends is null) or (not is_off and starts is not null and ends is not null and starts <> ends))
);
create index shift_changes_date_idx on public.shift_changes (business_date);
create trigger audit after insert or update or delete on public.shift_changes for each row execute function app.audit();

create function app.can_plan(p_agent uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select app.sees_agent(p_agent, 'hours', true) or app.sees_agent(p_agent, 'agents', true);
$fn$;

-- Gives a shift on one day, or takes the shift away.
create function public.set_shift(p_agent uuid, p_date date, p_off boolean, p_start time default null, p_end time default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  if not app.can_plan(p_agent) then raise exception 'You cannot change this agent''s shifts'; end if;
  if app.week_locked(p_date) or app.pay_locked(p_agent, p_date) then
    raise exception 'That day is already approved, so its shift cannot change';
  end if;
  if not p_off and (p_start is null or p_end is null) then raise exception 'Enter when the shift starts and ends'; end if;
  if not p_off and p_start = p_end then raise exception 'The shift must end at a different time than it starts'; end if;
  -- The plan for the day is being decided now, so an earlier "absent" mark no longer applies.
  delete from public.absences where agent_id = p_agent and business_date = p_date;
  insert into public.shift_changes (agent_id, business_date, is_off, starts, ends, note, created_by)
  values (p_agent, p_date, p_off, case when not p_off then p_start end, case when not p_off then p_end end, nullif(trim(p_note), ''), auth.uid())
  on conflict (agent_id, business_date) do update
    set is_off = excluded.is_off, starts = excluded.starts, ends = excluded.ends, note = excluded.note, created_by = excluded.created_by;
end;
$fn$;

-- Goes back to the usual shift for that day.
create function public.clear_shift(p_agent uuid, p_date date) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if not app.can_plan(p_agent) then raise exception 'You cannot change this agent''s shifts'; end if;
  if app.week_locked(p_date) or app.pay_locked(p_agent, p_date) then
    raise exception 'That day is already approved, so its shift cannot change';
  end if;
  delete from public.shift_changes where agent_id = p_agent and business_date = p_date;
end;
$fn$;

alter table public.shift_changes enable row level security;
create policy shift_changes_select on public.shift_changes for select to authenticated using (app.sees_agent_any(agent_id));

revoke all on public.shift_changes from anon, authenticated;
grant select on public.shift_changes to authenticated;
grant all on public.shift_changes to service_role;
revoke execute on function app.can_plan(uuid) from public;
grant execute on function app.can_plan(uuid) to authenticated, service_role;
revoke execute on function public.set_shift(uuid, date, boolean, time, time, text), public.clear_shift(uuid, date) from public, anon;
grant execute on function public.set_shift(uuid, date, boolean, time, time, text), public.clear_shift(uuid, date) to authenticated;
