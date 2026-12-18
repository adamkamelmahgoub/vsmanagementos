-- Victory Sync OS, phase 2: clients (names only for now), agents, assignments,
-- shifts, breaks, absences, time corrections and week approval.
--
-- Time rules:
--   * The server records every clock time (now()). The device clock is never used.
--   * A shift owns its business date: the date it starts on in the company time zone.
--   * Breaks are unpaid and tracked by start and end.
--   * One open shift per agent. A missed clock-out is flagged, never filled in.
--   * Agents never write time entries. Everything goes through the functions below.

create type public.shift_source as enum ('clock', 'manual');
create type public.fix_status as enum ('pending', 'approved', 'declined');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
-- Phase 5 adds contact, service, bill rate, dates and health to clients.
create table public.clients (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index clients_name_idx on public.clients (lower(name));

-- One row per profile with the agent role. Same id as the profile and the login.
create table public.agents (
  id                uuid primary key references public.profiles (id) on delete restrict,
  phone             text,
  daily_limit_hours numeric(4, 2) check (daily_limit_hours is null or (daily_limit_hours > 0 and daily_limit_hours <= 24)),
  shift_start       time,
  shift_end         time,
  shift_days        smallint[] not null default '{1,2,3,4,5}'
                      check (shift_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  team_lead_id      uuid references public.profiles (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index agents_team_lead_idx on public.agents (team_lead_id);

create table public.assignments (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.agents (id) on delete restrict,
  client_id  uuid not null references public.clients (id) on delete restrict,
  started_on date not null,
  ended_on   date check (ended_on is null or ended_on >= started_on),
  created_at timestamptz not null default now()
);
create unique index assignments_one_active_idx on public.assignments (agent_id) where ended_on is null;
create index assignments_client_idx on public.assignments (client_id);

-- Pay details live apart from the agent row so they can be locked down on their own.
create table public.agent_pay (
  agent_id        uuid primary key references public.agents (id) on delete restrict,
  hourly_rate_egp numeric(10, 2) check (hourly_rate_egp is null or hourly_rate_egp >= 0),
  payout_method   text,
  updated_at      timestamptz not null default now()
);

create table public.agent_notes (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.agents (id) on delete restrict,
  body       text not null check (length(trim(body)) > 0),
  author_id  uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index agent_notes_agent_idx on public.agent_notes (agent_id, created_at desc);

create table public.shifts (
  id               uuid primary key default gen_random_uuid(),
  agent_id         uuid not null references public.agents (id) on delete restrict,
  client_id        uuid references public.clients (id),
  business_date    date not null,
  clock_in         timestamptz not null,
  clock_out        timestamptz,
  -- True when the agent never clocked out. The shift is closed with zero hours
  -- and waits for a manager to enter the real times.
  missed_clock_out boolean not null default false,
  source           public.shift_source not null default 'clock',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (clock_out is null or clock_out >= clock_in)
);
create unique index shifts_one_open_idx on public.shifts (agent_id) where clock_out is null;
create index shifts_agent_date_idx on public.shifts (agent_id, business_date);
create index shifts_date_idx on public.shifts (business_date);

create table public.breaks (
  id         uuid primary key default gen_random_uuid(),
  shift_id   uuid not null references public.shifts (id) on delete cascade,
  started_at timestamptz not null,
  ended_at   timestamptz,
  check (ended_at is null or ended_at >= started_at)
);
create unique index breaks_one_open_idx on public.breaks (shift_id) where ended_at is null;
create index breaks_shift_idx on public.breaks (shift_id);

create table public.absences (
  agent_id      uuid not null references public.agents (id) on delete restrict,
  business_date date not null,
  note          text,
  marked_by     uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  primary key (agent_id, business_date)
);

-- Every change to recorded time: an agent's request for a fix, and every
-- correction a manager makes (with the required note, before and after).
create table public.time_corrections (
  id            uuid primary key default gen_random_uuid(),
  agent_id      uuid not null references public.agents (id) on delete restrict,
  business_date date not null,
  requested_by  uuid references public.profiles (id),
  note          text not null check (length(trim(note)) > 0),
  proposed_in   timestamptz,
  proposed_out  timestamptz,
  status        public.fix_status not null default 'pending',
  decided_by    uuid references public.profiles (id),
  decided_at    timestamptz,
  decision_note text,
  before        jsonb,
  after         jsonb,
  created_at    timestamptz not null default now()
);
create index time_corrections_agent_idx on public.time_corrections (agent_id, business_date);
create index time_corrections_pending_idx on public.time_corrections (status) where status = 'pending';

-- An approved week is locked. Weeks start on Monday.
create table public.approved_weeks (
  week_start  date primary key check (extract(isodow from week_start) = 1),
  approved_by uuid references public.profiles (id),
  approved_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- The business date of an instant: the calendar date in the company time zone.
create function app.business_date(p_at timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select (p_at at time zone (select s.timezone from public.settings s))::date;
$$;

create function app.week_start(p_date date) returns date
language sql immutable set search_path = '' as $$
  select (p_date - (extract(isodow from p_date)::int - 1));
$$;

create function app.week_locked(p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.approved_weeks w where w.week_start = app.week_start(p_date));
$$;

-- May the signed-in user see (or edit) this agent in this area?
-- Team leads only ever reach the agents assigned to them.
create function app.sees_agent(p_agent uuid, p_area public.app_area, p_edit boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when app.my_role() is null then false
    when app.my_role() = 'team_lead' then
      app.can(p_area, p_edit)
      and exists (select 1 from public.agents a where a.id = p_agent and a.team_lead_id = auth.uid())
    else app.can(p_area, p_edit)
  end;
$$;

-- The agent themself, or anyone who reaches them through a team screen.
create function app.sees_agent_any(p_agent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_agent = auth.uid() and app.my_role() is not null
      or app.sees_agent(p_agent, 'agents') or app.sees_agent(p_agent, 'hours')
      or app.sees_agent(p_agent, 'activity') or app.sees_agent(p_agent, 'payroll');
$$;

-- Audit ids for tables without an id column.
create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_row    jsonb;
  v_actor  uuid := auth.uid();
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and v_before = v_after then return null; end if;
  v_row := coalesce(v_after, v_before);
  insert into public.audit_log (actor_id, actor_email, action, table_name, row_id, before, after)
  values (
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'user_id', v_row ->> 'agent_id', v_row ->> 'role',
                                       v_row ->> 'area', v_row ->> 'business_date', v_row ->> 'week_start')),
    v_before,
    v_after
  );
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rules enforced on every write, whoever makes it
-- ---------------------------------------------------------------------------
create function app.ensure_agent_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'agent' then
    insert into public.agents (id) values (new.id) on conflict (id) do nothing;
  end if;
  return null;
end;
$$;
create trigger profiles_agent_row after insert or update of role on public.profiles
  for each row execute function app.ensure_agent_row();
insert into public.agents (id) select p.id from public.profiles p where p.role = 'agent' on conflict do nothing;

create function app.shifts_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.shifts;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if app.week_locked(v_row.business_date) or (tg_op = 'UPDATE' and app.week_locked(old.business_date)) then
    raise exception 'That week is approved and locked';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if exists (
    select 1 from public.shifts s
    where s.agent_id = new.agent_id and s.id <> new.id
      and tstzrange(s.clock_in, coalesce(s.clock_out, 'infinity'), '[)')
       && tstzrange(new.clock_in, coalesce(new.clock_out, 'infinity'), '[)')
      and s.clock_in <> coalesce(s.clock_out, 'infinity')
      and new.clock_in <> coalesce(new.clock_out, 'infinity')) then
    raise exception 'These times overlap another shift for this agent';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger shifts_guard before insert or update or delete on public.shifts
  for each row execute function app.shifts_guard();

create function app.breaks_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row   public.breaks;
  v_shift public.shifts;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  select * into v_shift from public.shifts s where s.id = v_row.shift_id;
  if not found then return v_row; end if;  -- the shift is being deleted with its breaks
  if app.week_locked(v_shift.business_date) then
    raise exception 'That week is approved and locked';
  end if;
  if tg_op <> 'DELETE' and (new.started_at < v_shift.clock_in
       or coalesce(new.ended_at, new.started_at) > coalesce(v_shift.clock_out, 'infinity')) then
    raise exception 'A break must be inside its shift';
  end if;
  return v_row;
end;
$$;
create trigger breaks_guard before insert or update or delete on public.breaks
  for each row execute function app.breaks_guard();

create function app.absences_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.absences;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if app.week_locked(v_row.business_date) then
    raise exception 'That week is approved and locked';
  end if;
  return v_row;
end;
$$;
create trigger absences_guard before insert or update or delete on public.absences
  for each row execute function app.absences_guard();

create trigger clients_touch before update on public.clients for each row execute function app.touch_updated_at();
create trigger agents_touch before update on public.agents for each row execute function app.touch_updated_at();
create trigger agent_pay_touch before update on public.agent_pay for each row execute function app.touch_updated_at();

create trigger audit after insert or update or delete on public.clients for each row execute function app.audit();
create trigger audit after insert or update or delete on public.agents for each row execute function app.audit();
create trigger audit after insert or update or delete on public.assignments for each row execute function app.audit();
create trigger audit after insert or update or delete on public.agent_pay for each row execute function app.audit();
create trigger audit after insert or update or delete on public.agent_notes for each row execute function app.audit();
create trigger audit after insert or update or delete on public.shifts for each row execute function app.audit();
create trigger audit after insert or update or delete on public.breaks for each row execute function app.audit();
create trigger audit after insert or update or delete on public.absences for each row execute function app.audit();
create trigger audit after insert or update or delete on public.time_corrections for each row execute function app.audit();
create trigger audit after insert or update or delete on public.approved_weeks for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Hours per shift. Runs with the caller's permissions.
-- An open shift or break counts up to now.
-- ---------------------------------------------------------------------------
create view public.shift_hours with (security_invoker = true) as
select
  s.id, s.agent_id, s.client_id, s.business_date, s.clock_in, s.clock_out,
  s.missed_clock_out, s.source,
  b.break_seconds,
  b.on_break,
  greatest(0, extract(epoch from coalesce(s.clock_out, now()) - s.clock_in) - b.break_seconds)::numeric as worked_seconds
from public.shifts s
cross join lateral (
  select coalesce(sum(extract(epoch from coalesce(k.ended_at, now()) - k.started_at)), 0)::numeric as break_seconds,
         coalesce(bool_or(k.ended_at is null), false) as on_break
  from public.breaks k where k.shift_id = s.id
) b;

-- ---------------------------------------------------------------------------
-- The clock (agents)
-- ---------------------------------------------------------------------------
-- A shift left open this long was never clocked out of.
create function app.stale_after() returns interval
language sql immutable set search_path = '' as $$ select interval '16 hours' $$;

-- Closes a forgotten shift with zero hours and a flag. Nothing is guessed.
create function app.close_missed(p_shift uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.breaks where shift_id = p_shift and ended_at is null;
  update public.shifts set clock_out = clock_in, missed_clock_out = true where id = p_shift;
  delete from public.breaks where shift_id = p_shift;
end;
$$;

create function public.clock_in() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := auth.uid();
  v_open public.shifts;
  v_missed boolean := false;
begin
  if app.my_role() is distinct from 'agent' then
    raise exception 'Only agents clock in';
  end if;
  select * into v_open from public.shifts s where s.agent_id = v_me and s.clock_out is null;
  if found then
    if now() - v_open.clock_in <= app.stale_after() then
      raise exception 'You are already clocked in';
    end if;
    perform app.close_missed(v_open.id);
    v_missed := true;
  end if;
  insert into public.shifts (agent_id, client_id, business_date, clock_in)
  values (
    v_me,
    (select a.client_id from public.assignments a where a.agent_id = v_me and a.ended_on is null),
    app.business_date(now()),
    now()
  );
  return case when v_missed then 'missed_previous' else 'ok' end;
end;
$$;

create function public.clock_out() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := auth.uid();
  v_open public.shifts;
begin
  if app.my_role() is distinct from 'agent' then
    raise exception 'Only agents clock out';
  end if;
  select * into v_open from public.shifts s where s.agent_id = v_me and s.clock_out is null;
  if not found then
    raise exception 'You are not clocked in';
  end if;
  if now() - v_open.clock_in > app.stale_after() then
    perform app.close_missed(v_open.id);
    return 'missed';
  end if;
  update public.breaks set ended_at = now() where shift_id = v_open.id and ended_at is null;
  update public.shifts set clock_out = now() where id = v_open.id;
  return 'ok';
end;
$$;

create function public.break_start() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_shift uuid;
begin
  select s.id into v_shift from public.shifts s
  where s.agent_id = auth.uid() and s.clock_out is null and app.my_role() = 'agent';
  if v_shift is null then raise exception 'You are not clocked in'; end if;
  if exists (select 1 from public.breaks b where b.shift_id = v_shift and b.ended_at is null) then
    raise exception 'You are already on a break';
  end if;
  insert into public.breaks (shift_id, started_at) values (v_shift, now());
end;
$$;

create function public.break_end() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_break uuid;
begin
  select b.id into v_break from public.breaks b
  join public.shifts s on s.id = b.shift_id
  where s.agent_id = auth.uid() and s.clock_out is null and b.ended_at is null and app.my_role() = 'agent';
  if v_break is null then raise exception 'You are not on a break'; end if;
  update public.breaks set ended_at = now() where id = v_break;
end;
$$;

create function public.request_fix(
  p_date date, p_note text, p_in timestamptz default null, p_out timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if app.my_role() is distinct from 'agent' then
    raise exception 'Only agents ask for a fix';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Say what needs fixing';
  end if;
  if p_date > app.business_date(now()) then
    raise exception 'That day has not happened yet';
  end if;
  if app.week_locked(p_date) then
    raise exception 'That week is approved and locked';
  end if;
  insert into public.time_corrections (agent_id, business_date, requested_by, note, proposed_in, proposed_out)
  values (auth.uid(), p_date, auth.uid(), trim(p_note), p_in, p_out)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Corrections and approval (owner, managers, and team leads for their agents)
-- ---------------------------------------------------------------------------
create function app.day_snapshot(p_agent uuid, p_date date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'absent', exists (select 1 from public.absences a where a.agent_id = p_agent and a.business_date = p_date),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'clock_in', h.clock_in, 'clock_out', h.clock_out, 'break_minutes', round(h.break_seconds / 60),
        'missed_clock_out', h.missed_clock_out, 'source', h.source) order by h.clock_in)
      from public.shift_hours h where h.agent_id = p_agent and h.business_date = p_date), '[]'::jsonb));
$$;

-- Sets one agent's day to exactly one shift (or to no hours when p_in is null).
-- A note is always required. Optionally answers an agent's request.
create function public.save_day(
  p_agent uuid, p_date date, p_in timestamptz, p_out timestamptz,
  p_break_minutes integer, p_note text, p_request uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_shift  uuid;
  v_break  integer := coalesce(p_break_minutes, 0);
begin
  if not app.sees_agent(p_agent, 'hours', true) then
    raise exception 'You cannot change this agent''s hours';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'A note is required for every correction';
  end if;
  if app.week_locked(p_date) then
    raise exception 'That week is approved and locked';
  end if;
  if p_in is not null then
    if p_out is null or p_out <= p_in then
      raise exception 'Clock out must be after clock in';
    end if;
    if p_out > now() then
      raise exception 'Clock out cannot be in the future';
    end if;
    if app.business_date(p_in) <> p_date then
      raise exception 'The shift must start on the day being corrected';
    end if;
    if v_break < 0 or v_break * interval '1 minute' >= p_out - p_in then
      raise exception 'The break must be shorter than the shift';
    end if;
  end if;
  if exists (select 1 from public.shifts s where s.agent_id = p_agent and s.business_date = p_date
             and s.clock_out is null and now() - s.clock_in <= app.stale_after()) then
    raise exception 'This agent is clocked in right now. Correct the day after they clock out';
  end if;

  v_before := app.day_snapshot(p_agent, p_date);
  delete from public.shifts where agent_id = p_agent and business_date = p_date;
  if p_in is not null then
    delete from public.absences where agent_id = p_agent and business_date = p_date;
    insert into public.shifts (agent_id, client_id, business_date, clock_in, clock_out, source)
    values (
      p_agent,
      (select a.client_id from public.assignments a
       where a.agent_id = p_agent and a.started_on <= p_date and (a.ended_on is null or a.ended_on >= p_date)
       order by a.started_on desc limit 1),
      p_date, p_in, p_out, 'manual')
    returning id into v_shift;
    if v_break > 0 then
      insert into public.breaks (shift_id, started_at, ended_at)
      values (v_shift, p_in, p_in + v_break * interval '1 minute');
    end if;
  end if;

  if p_request is not null then
    update public.time_corrections
    set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note),
        before = v_before, after = app.day_snapshot(p_agent, p_date)
    where id = p_request and agent_id = p_agent and status = 'pending';
    if not found then raise exception 'That request has already been answered'; end if;
  else
    insert into public.time_corrections
      (agent_id, business_date, requested_by, note, proposed_in, proposed_out, status, decided_by, decided_at, before, after)
    values (p_agent, p_date, auth.uid(), trim(p_note), p_in, p_out, 'approved', auth.uid(), now(),
            v_before, app.day_snapshot(p_agent, p_date));
  end if;
end;
$$;

create function public.decline_fix(p_request uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid;
begin
  select c.agent_id into v_agent from public.time_corrections c where c.id = p_request and c.status = 'pending';
  if v_agent is null then raise exception 'That request has already been answered'; end if;
  if not app.sees_agent(v_agent, 'hours', true) then
    raise exception 'You cannot change this agent''s hours';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Say why, so the agent knows';
  end if;
  update public.time_corrections
  set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note)
  where id = p_request;
end;
$$;

create function public.set_absent(p_agent uuid, p_date date, p_absent boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.sees_agent(p_agent, 'hours', true) then
    raise exception 'You cannot change this agent''s hours';
  end if;
  if p_absent then
    if exists (select 1 from public.shifts s where s.agent_id = p_agent and s.business_date = p_date) then
      raise exception 'This day has hours. Set it to no hours first';
    end if;
    insert into public.absences (agent_id, business_date, note, marked_by)
    values (p_agent, p_date, nullif(trim(p_note), ''), auth.uid())
    on conflict (agent_id, business_date) do update set note = excluded.note, marked_by = excluded.marked_by;
  else
    delete from public.absences where agent_id = p_agent and business_date = p_date;
  end if;
end;
$$;

-- Approving a week locks it. Owner and managers only.
create function public.approve_week(p_week_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.can('hours', true) and app.my_role() in ('owner', 'manager')) then
    raise exception 'Only the owner or a manager can approve a week';
  end if;
  if extract(isodow from p_week_start) <> 1 then
    raise exception 'A week starts on Monday';
  end if;
  if p_week_start + 6 >= app.business_date(now()) then
    raise exception 'A week can be approved once it has ended';
  end if;
  if exists (select 1 from public.shifts s
             where s.business_date between p_week_start and p_week_start + 6 and s.clock_out is null) then
    raise exception 'Someone is still clocked in on a shift from that week';
  end if;
  if exists (select 1 from public.shifts s
             where s.business_date between p_week_start and p_week_start + 6 and s.missed_clock_out) then
    raise exception 'Fix the missed clock-outs in that week first';
  end if;
  if exists (select 1 from public.time_corrections c
             where c.business_date between p_week_start and p_week_start + 6 and c.status = 'pending') then
    raise exception 'Answer the open fix requests for that week first';
  end if;
  insert into public.approved_weeks (week_start, approved_by) values (p_week_start, auth.uid());
end;
$$;

create function public.unlock_week(p_week_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then
    raise exception 'Only the owner can unlock an approved week';
  end if;
  delete from public.approved_weeks where week_start = p_week_start;
end;
$$;

-- ---------------------------------------------------------------------------
-- Agent admin (people with Agents edit)
-- ---------------------------------------------------------------------------
create function public.set_agent_login(p_agent uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.sees_agent(p_agent, 'agents', true) then
    raise exception 'You cannot change this agent';
  end if;
  update public.profiles set status = case when p_on then 'active' else 'paused' end::public.user_status
  where id = p_agent and role = 'agent' and status <> 'removed';
end;
$$;

create function public.set_agent_client(p_agent uuid, p_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := app.business_date(now());
begin
  if not app.sees_agent(p_agent, 'agents', true) then
    raise exception 'You cannot change this agent';
  end if;
  if exists (select 1 from public.assignments a
             where a.agent_id = p_agent and a.ended_on is null and a.client_id is not distinct from p_client) then
    return;
  end if;
  -- An assignment that started today is replaced, not kept as a one-day stint.
  delete from public.assignments where agent_id = p_agent and ended_on is null and started_on >= v_today;
  update public.assignments set ended_on = v_today - 1 where agent_id = p_agent and ended_on is null;
  if p_client is not null then
    insert into public.assignments (agent_id, client_id, started_on) values (p_agent, p_client, v_today);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.clients          enable row level security;
alter table public.agents           enable row level security;
alter table public.assignments      enable row level security;
alter table public.agent_pay        enable row level security;
alter table public.agent_notes      enable row level security;
alter table public.shifts           enable row level security;
alter table public.breaks           enable row level security;
alter table public.absences         enable row level security;
alter table public.time_corrections enable row level security;
alter table public.approved_weeks   enable row level security;

-- Client names: staff, and an agent for the clients they have been assigned to.
create policy clients_select on public.clients for select to authenticated
  using (app.my_role() in ('owner', 'manager', 'finance', 'team_lead')
         or exists (select 1 from public.assignments a
                    where a.client_id = clients.id and a.agent_id = (select auth.uid())));
create policy clients_insert on public.clients for insert to authenticated
  with check (app.can('clients', true) or app.can('agents', true));
create policy clients_update on public.clients for update to authenticated
  using (app.can('clients', true)) with check (app.can('clients', true));

create policy agents_select on public.agents for select to authenticated
  using (app.sees_agent_any(id));
create policy agents_update on public.agents for update to authenticated
  using (app.sees_agent(id, 'agents', true)) with check (app.sees_agent(id, 'agents', true));

create policy assignments_select on public.assignments for select to authenticated
  using (app.sees_agent_any(agent_id));

-- Pay: the agent's own, or people with Payroll. Team leads can never have Payroll.
create policy agent_pay_select on public.agent_pay for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null) or app.can('payroll'));
create policy agent_pay_insert on public.agent_pay for insert to authenticated
  with check (app.can('payroll', true));
create policy agent_pay_update on public.agent_pay for update to authenticated
  using (app.can('payroll', true)) with check (app.can('payroll', true));

-- Notes are for management. The agent does not see them.
create policy agent_notes_select on public.agent_notes for select to authenticated
  using (app.sees_agent(agent_id, 'agents'));
create policy agent_notes_insert on public.agent_notes for insert to authenticated
  with check (app.sees_agent(agent_id, 'agents', true) and author_id = (select auth.uid()));

-- Time: read your own, or the agents you reach. No direct writes for anyone.
create policy shifts_select on public.shifts for select to authenticated
  using (app.sees_agent_any(agent_id));
create policy breaks_select on public.breaks for select to authenticated
  using (exists (select 1 from public.shifts s where s.id = shift_id and app.sees_agent_any(s.agent_id)));
create policy absences_select on public.absences for select to authenticated
  using (app.sees_agent_any(agent_id));
create policy time_corrections_select on public.time_corrections for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null)
         or app.sees_agent(agent_id, 'hours') or app.sees_agent(agent_id, 'payroll'));
create policy approved_weeks_select on public.approved_weeks for select to authenticated
  using (app.my_role() is not null);

-- People who manage agents see agent logins (and team leads, to assign them)
-- without needing the Users screen. People with Agents edit can add an agent.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or app.can('users')
         or (role = 'agent' and app.sees_agent_any(id))
         or (role = 'team_lead' and app.can('agents')));
drop policy profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated
  with check (app.can('users', true)
              or (role = 'agent' and app.can('agents', true) and app.my_role() <> 'team_lead'));

-- ---------------------------------------------------------------------------
-- Grants. Nothing for anon. Time tables are read only: writes go through functions.
-- ---------------------------------------------------------------------------
revoke all on public.clients, public.agents, public.assignments, public.agent_pay, public.agent_notes,
              public.shifts, public.breaks, public.absences, public.time_corrections,
              public.approved_weeks, public.shift_hours
  from anon, authenticated;

grant select on public.clients, public.agents, public.assignments, public.agent_pay, public.agent_notes,
                public.shifts, public.breaks, public.absences, public.time_corrections,
                public.approved_weeks, public.shift_hours
  to authenticated;
grant insert (name) on public.clients to authenticated;
grant update (name, is_active) on public.clients to authenticated;
grant update (phone, daily_limit_hours, shift_start, shift_end, shift_days, team_lead_id) on public.agents to authenticated;
grant insert (agent_id, hourly_rate_egp, payout_method) on public.agent_pay to authenticated;
grant update (hourly_rate_egp, payout_method) on public.agent_pay to authenticated;
grant insert (agent_id, body) on public.agent_notes to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;

revoke execute on function
  public.clock_in(), public.clock_out(), public.break_start(), public.break_end(),
  public.request_fix(date, text, timestamptz, timestamptz),
  public.save_day(uuid, date, timestamptz, timestamptz, integer, text, uuid),
  public.decline_fix(uuid, text), public.set_absent(uuid, date, boolean, text),
  public.approve_week(date), public.unlock_week(date),
  public.set_agent_login(uuid, boolean), public.set_agent_client(uuid, uuid)
  from public, anon;
grant execute on function
  public.clock_in(), public.clock_out(), public.break_start(), public.break_end(),
  public.request_fix(date, text, timestamptz, timestamptz),
  public.save_day(uuid, date, timestamptz, timestamptz, integer, text, uuid),
  public.decline_fix(uuid, text), public.set_absent(uuid, date, boolean, text),
  public.approve_week(date), public.unlock_week(date),
  public.set_agent_login(uuid, boolean), public.set_agent_client(uuid, uuid)
  to authenticated;
