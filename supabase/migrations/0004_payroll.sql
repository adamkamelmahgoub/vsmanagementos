-- Victory Sync OS: pay periods, rates, payroll, bonus rules and payslips.
--
-- Pay is hourly in EGP: hours in the period times the agent's rate for that
-- period, plus bonuses, minus deductions. Payment itself happens outside the app.
-- A rate belongs to a whole pay period. A change applies from the next period
-- unless the owner chooses the current one.

create type public.payroll_status as enum ('approved', 'paid');
create type public.adjustment_kind as enum ('bonus', 'deduction');
create type public.bonus_rule_kind as enum ('top_per_week', 'per_unit');

-- ---------------------------------------------------------------------------
-- Pay periods (worked out from the rule in Settings)
-- ---------------------------------------------------------------------------
create function app.period_start(p_date date) returns date
language sql stable security definer set search_path = '' as $$
  select s.pay_period_anchor
       + (floor((p_date - s.pay_period_anchor)::numeric / s.pay_period_days) * s.pay_period_days)::int
  from public.settings s;
$$;

create function app.period_end(p_start date) returns date
language sql stable security definer set search_path = '' as $$
  select p_start + s.pay_period_days - 1 from public.settings s;
$$;

-- ---------------------------------------------------------------------------
-- Rates
-- ---------------------------------------------------------------------------
create table public.agent_rates (
  agent_id        uuid not null references public.agents (id) on delete restrict,
  -- Always the first day of a pay period.
  effective_from  date not null,
  hourly_rate_egp numeric(10, 2) not null check (hourly_rate_egp >= 0),
  created_by      uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  primary key (agent_id, effective_from)
);

insert into public.agent_rates (agent_id, effective_from, hourly_rate_egp)
select p.agent_id, date '2000-01-01', p.hourly_rate_egp from public.agent_pay p where p.hourly_rate_egp is not null;
alter table public.agent_pay drop column hourly_rate_egp;

create function app.rate_on(p_agent uuid, p_date date) returns numeric
language sql stable security definer set search_path = '' as $$
  select r.hourly_rate_egp from public.agent_rates r
  where r.agent_id = p_agent and r.effective_from <= app.period_start(p_date)
  order by r.effective_from desc limit 1;
$$;

-- The rate for the current period, and the next change if one is waiting.
create view public.agent_rate_now with (security_invoker = true) as
select a.id as agent_id,
       (select r.hourly_rate_egp from public.agent_rates r
        where r.agent_id = a.id and r.effective_from <= app.period_start(app.business_date(now()))
        order by r.effective_from desc limit 1) as hourly_rate_egp,
       n.hourly_rate_egp as next_rate_egp,
       n.effective_from as next_from
from public.agents a
left join lateral (
  select r.hourly_rate_egp, r.effective_from from public.agent_rates r
  where r.agent_id = a.id and r.effective_from > app.period_start(app.business_date(now()))
  order by r.effective_from limit 1
) n on true;

-- ---------------------------------------------------------------------------
-- Payroll tables
-- ---------------------------------------------------------------------------
create table public.bonus_rules (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  -- top_per_week: a fixed amount to whoever has the most of a metric in each week.
  -- per_unit: an amount for every one of a metric.
  kind       public.bonus_rule_kind not null,
  metric_id  uuid not null references public.metric_definitions (id),
  amount_egp numeric(10, 2) not null check (amount_egp > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payroll_adjustments (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references public.agents (id) on delete restrict,
  period_start date not null,
  kind         public.adjustment_kind not null,
  amount_egp   numeric(10, 2) not null check (amount_egp > 0),
  note         text not null check (length(trim(note)) > 0),
  created_by   uuid references public.profiles (id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index payroll_adjustments_idx on public.payroll_adjustments (period_start, agent_id);

-- A row exists once an agent's period is approved. Before that the numbers are live.
create table public.payroll_lines (
  agent_id      uuid not null references public.agents (id) on delete restrict,
  period_start  date not null,
  period_end    date not null,
  status        public.payroll_status not null default 'approved',
  seconds       numeric not null,
  hours         numeric(8, 2) not null,
  rate_egp      numeric(10, 2) not null,
  base_egp      numeric(12, 2) not null,
  bonus_egp     numeric(12, 2) not null,
  deduction_egp numeric(12, 2) not null,
  total_egp     numeric(12, 2) not null,
  detail        jsonb not null default '[]'::jsonb,
  approved_by   uuid references public.profiles (id),
  approved_at   timestamptz not null default now(),
  paid_by       uuid references public.profiles (id),
  paid_on       date,
  paid_method   text,
  primary key (agent_id, period_start)
);
create index payroll_lines_period_idx on public.payroll_lines (period_start);

create table public.payslips (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references public.agents (id) on delete restrict,
  period_start date not null,
  period_end   date not null,
  data         jsonb not null,
  created_at   timestamptz not null default now(),
  emailed_at   timestamptz,
  unique (agent_id, period_start)
);

-- Audit row ids for the new tables include the period.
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
                                       v_row ->> 'area', v_row ->> 'business_date', v_row ->> 'week_start',
                                       v_row ->> 'period_start', v_row ->> 'effective_from')),
    v_before,
    v_after
  );
  return null;
end;
$$;

create trigger bonus_rules_touch before update on public.bonus_rules for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.agent_rates for each row execute function app.audit();
create trigger audit after insert or update or delete on public.bonus_rules for each row execute function app.audit();
create trigger audit after insert or update or delete on public.payroll_adjustments for each row execute function app.audit();
create trigger audit after insert or update or delete on public.payroll_lines for each row execute function app.audit();
create trigger audit after insert or update or delete on public.payslips for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Approved payroll locks the hours it was built from
-- ---------------------------------------------------------------------------
create function app.pay_locked(p_agent uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payroll_lines l
                 where l.agent_id = p_agent and p_date between l.period_start and l.period_end);
$$;

create function app.pay_lock_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op <> 'INSERT' and app.pay_locked(old.agent_id, old.business_date))
     or (tg_op <> 'DELETE' and app.pay_locked(new.agent_id, new.business_date)) then
    raise exception 'Payroll for that period is approved, so its hours are locked';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create function app.pay_lock_breaks_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_shift uuid;
begin
  if tg_op = 'DELETE' then v_shift := old.shift_id; else v_shift := new.shift_id; end if;
  if exists (select 1 from public.shifts s where s.id = v_shift and app.pay_locked(s.agent_id, s.business_date)) then
    raise exception 'Payroll for that period is approved, so its hours are locked';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger pay_lock before insert or update or delete on public.shifts for each row execute function app.pay_lock_guard();
create trigger pay_lock before insert or update or delete on public.breaks for each row execute function app.pay_lock_breaks_guard();
create trigger pay_lock before insert or update or delete on public.absences for each row execute function app.pay_lock_guard();

create function app.adjustments_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.payroll_adjustments;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if v_row.period_start <> app.period_start(v_row.period_start) then
    raise exception 'That is not the first day of a pay period';
  end if;
  if exists (select 1 from public.payroll_lines l where l.agent_id = v_row.agent_id and l.period_start = v_row.period_start) then
    raise exception 'Payroll for that period is already approved';
  end if;
  return v_row;
end;
$$;
create trigger adjustments_guard before insert or update or delete on public.payroll_adjustments
  for each row execute function app.adjustments_guard();

-- ---------------------------------------------------------------------------
-- The calculation
-- ---------------------------------------------------------------------------
create function app.payroll_calc(p_agent uuid, p_start date)
returns table (seconds numeric, hours numeric, rate_egp numeric, base_egp numeric,
               bonus_egp numeric, deduction_egp numeric, total_egp numeric, detail jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_end     date := app.period_end(p_start);
  v_today   date := app.business_date(now());
  v_seconds numeric;
  v_rate    numeric := coalesce(app.rate_on(p_agent, p_start), 0);
  v_base    numeric;
  v_bonus   numeric := 0;
  v_ded     numeric := 0;
  v_detail  jsonb := '[]'::jsonb;
  v_rule    record;
  v_units   numeric;
  v_week    date;
  v_adj     record;
begin
  select coalesce(sum(h.worked_seconds), 0) into v_seconds from public.shift_hours h
  where h.agent_id = p_agent and h.business_date between p_start and v_end;
  -- Pay is on the exact time worked, rounded to the piastre once at the end.
  v_base := round(v_seconds / 3600 * v_rate, 2);

  for v_rule in select r.* from public.bonus_rules r where r.is_active order by r.created_at loop
    if v_rule.kind = 'per_unit' then
      select coalesce(sum(e.value), 0) into v_units from public.metric_entries e
      where e.metric_id = v_rule.metric_id and e.agent_id = p_agent and e.business_date between p_start and v_end;
      if v_units > 0 then
        v_bonus := v_bonus + round(v_units * v_rule.amount_egp, 2);
        v_detail := v_detail || jsonb_build_object('kind', 'bonus', 'label', v_rule.name || ' (' || trim(to_char(v_units, 'FM999999990.##'), '.') || ')',
                                                   'amount', round(v_units * v_rule.amount_egp, 2));
      end if;
    else
      -- Each finished week (Monday to Sunday) belongs to the period its Sunday falls in.
      for v_week in
        select d::date from generate_series(app.week_start(p_start), v_end, interval '7 days') d
        where d::date + 6 between p_start and v_end and d::date + 6 < v_today
      loop
        if exists (
          select 1 from (
            select e.agent_id, sum(e.value) as total,
                   max(sum(e.value)) over () as best
            from public.metric_entries e
            where e.metric_id = v_rule.metric_id and e.agent_id is not null
              and e.business_date between v_week and v_week + 6
            group by e.agent_id
          ) t where t.agent_id = p_agent and t.total = t.best and t.best > 0) then
          v_bonus := v_bonus + v_rule.amount_egp;
          v_detail := v_detail || jsonb_build_object('kind', 'bonus', 'label', v_rule.name || ', week of ' || to_char(v_week, 'FMDD Mon'),
                                                     'amount', v_rule.amount_egp);
        end if;
      end loop;
    end if;
  end loop;

  for v_adj in select a.* from public.payroll_adjustments a
               where a.agent_id = p_agent and a.period_start = p_start order by a.created_at loop
    if v_adj.kind = 'bonus' then v_bonus := v_bonus + v_adj.amount_egp; else v_ded := v_ded + v_adj.amount_egp; end if;
    v_detail := v_detail || jsonb_build_object('kind', v_adj.kind, 'label', v_adj.note, 'amount', v_adj.amount_egp, 'id', v_adj.id);
  end loop;

  return query select v_seconds, round(v_seconds / 3600, 2), v_rate, v_base, v_bonus, v_ded, v_base + v_bonus - v_ded, v_detail;
end;
$$;

create type public.payroll_row as (
  agent_id uuid, period_start date, period_end date, status text,
  seconds numeric, hours numeric, rate_egp numeric, base_egp numeric, bonus_egp numeric,
  deduction_egp numeric, total_egp numeric, detail jsonb,
  approved_at timestamptz, paid_on date, paid_method text);

create function app.payroll_row_for(p_agent uuid, p_start date) returns public.payroll_row
language plpgsql stable security definer set search_path = '' as $$
declare
  v_line public.payroll_lines;
  v_out  public.payroll_row;
  c      record;
begin
  select * into v_line from public.payroll_lines l where l.agent_id = p_agent and l.period_start = p_start;
  if found then
    v_out := (p_agent, p_start, v_line.period_end, v_line.status::text, v_line.seconds, v_line.hours, v_line.rate_egp,
              v_line.base_egp, v_line.bonus_egp, v_line.deduction_egp, v_line.total_egp, v_line.detail,
              v_line.approved_at, v_line.paid_on, v_line.paid_method);
  else
    select * into c from app.payroll_calc(p_agent, p_start);
    v_out := (p_agent, p_start, app.period_end(p_start), 'to_check', c.seconds, c.hours, c.rate_egp,
              c.base_egp, c.bonus_egp, c.deduction_egp, c.total_egp, c.detail, null, null, null);
  end if;
  return v_out;
end;
$$;

-- Everyone's payroll for one period (people with Payroll).
create function public.payroll_overview(p_start date) returns setof public.payroll_row
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('payroll') then
    raise exception 'You cannot see payroll';
  end if;
  return query
    select (app.payroll_row_for(a.id, app.period_start(p_start))).*
    from public.agents a join public.profiles p on p.id = a.id
    where p.status <> 'removed'
       or exists (select 1 from public.shifts s where s.agent_id = a.id
                  and s.business_date between app.period_start(p_start) and app.period_end(app.period_start(p_start)))
    order by p.full_name;
end;
$$;

-- An agent's own pay for one period.
create function public.my_pay(p_start date) returns setof public.payroll_row
language sql stable security definer set search_path = '' as $$
  select (app.payroll_row_for(auth.uid(), app.period_start(p_start))).*
  where app.my_role() = 'agent';
$$;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------
create function public.set_agent_rate(p_agent uuid, p_rate numeric, p_this_period boolean default false) returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_current date := app.period_start(app.business_date(now()));
  v_from    date;
begin
  if not app.can('payroll', true) then
    raise exception 'You cannot change pay';
  end if;
  if p_rate is null or p_rate < 0 then
    raise exception 'Enter a rate of zero or more';
  end if;
  -- A first rate always covers the current period; later changes wait for the next one unless told otherwise.
  if p_this_period or not exists (select 1 from public.agent_rates r where r.agent_id = p_agent and r.effective_from <= v_current) then
    v_from := v_current;
  else
    v_from := app.period_end(v_current) + 1;
  end if;
  if exists (select 1 from public.payroll_lines l where l.agent_id = p_agent and l.period_start = v_from) then
    raise exception 'Payroll for that period is already approved';
  end if;
  insert into public.agent_rates (agent_id, effective_from, hourly_rate_egp, created_by)
  values (p_agent, v_from, p_rate, auth.uid())
  on conflict (agent_id, effective_from) do update set hourly_rate_egp = excluded.hourly_rate_egp, created_by = excluded.created_by;
  -- Choosing the current period replaces any change that was waiting.
  if v_from = v_current then
    delete from public.agent_rates where agent_id = p_agent and effective_from > v_current;
  end if;
  return v_from;
end;
$$;

create function public.approve_payroll(p_agent uuid, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_start date := app.period_start(p_start);
  v_end   date := app.period_end(app.period_start(p_start));
  c       record;
begin
  if not app.can('payroll', true) then
    raise exception 'You cannot approve payroll';
  end if;
  if v_end >= app.business_date(now()) then
    raise exception 'Payroll can be approved once the pay period has ended';
  end if;
  if exists (select 1 from public.payroll_lines l where l.agent_id = p_agent and l.period_start = v_start) then
    raise exception 'Already approved';
  end if;
  if app.rate_on(p_agent, v_start) is null then
    raise exception 'This agent has no hourly rate for that period';
  end if;
  if exists (select 1 from public.shifts s where s.agent_id = p_agent and s.business_date between v_start and v_end
             and (s.clock_out is null or s.missed_clock_out)) then
    raise exception 'Fix the open or missed clock-outs in that period first';
  end if;
  if exists (select 1 from public.time_corrections t where t.agent_id = p_agent and t.status = 'pending'
             and t.business_date between v_start and v_end) then
    raise exception 'Answer this agent''s fix requests for that period first';
  end if;
  select * into c from app.payroll_calc(p_agent, v_start);
  insert into public.payroll_lines (agent_id, period_start, period_end, seconds, hours, rate_egp, base_egp,
                                    bonus_egp, deduction_egp, total_egp, detail, approved_by)
  values (p_agent, v_start, v_end, c.seconds, c.hours, c.rate_egp, c.base_egp,
          c.bonus_egp, c.deduction_egp, c.total_egp, c.detail, auth.uid());
end;
$$;

-- Undo an approval that has not been paid. Owner only.
create function public.reopen_payroll(p_agent uuid, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then
    raise exception 'Only the owner can reopen approved payroll';
  end if;
  delete from public.payroll_lines where agent_id = p_agent and period_start = app.period_start(p_start) and status = 'approved';
  if not found then raise exception 'Nothing to reopen. Paid payroll cannot be reopened'; end if;
end;
$$;

-- Records that the agent was paid (outside the app) and creates the payslip.
create function public.mark_paid(p_agent uuid, p_start date, p_method text, p_paid_on date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_line public.payroll_lines;
  v_on   date := coalesce(p_paid_on, app.business_date(now()));
  v_id   uuid;
begin
  if not app.can('payroll', true) then
    raise exception 'You cannot mark payroll paid';
  end if;
  if coalesce(trim(p_method), '') = '' then
    raise exception 'Say how it was paid';
  end if;
  if v_on > app.business_date(now()) then
    raise exception 'The pay date cannot be in the future';
  end if;
  update public.payroll_lines set status = 'paid', paid_by = auth.uid(), paid_on = v_on, paid_method = trim(p_method)
  where agent_id = p_agent and period_start = app.period_start(p_start) and status = 'approved'
  returning * into v_line;
  if not found then raise exception 'Approve this agent''s payroll first'; end if;

  insert into public.payslips (agent_id, period_start, period_end, data)
  values (p_agent, v_line.period_start, v_line.period_end, jsonb_build_object(
    'agent_name', (select p.full_name from public.profiles p where p.id = p_agent),
    'company', (select s.company_name from public.settings s),
    'period_start', v_line.period_start, 'period_end', v_line.period_end,
    'hours', v_line.hours, 'rate_egp', v_line.rate_egp, 'base_egp', v_line.base_egp,
    'bonus_egp', v_line.bonus_egp, 'deduction_egp', v_line.deduction_egp, 'total_egp', v_line.total_egp,
    'detail', v_line.detail, 'paid_on', v_on, 'paid_method', trim(p_method)))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.agent_rates         enable row level security;
alter table public.bonus_rules         enable row level security;
alter table public.payroll_adjustments enable row level security;
alter table public.payroll_lines       enable row level security;
alter table public.payslips            enable row level security;

create policy agent_rates_select on public.agent_rates for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null) or app.can('payroll'));
create policy bonus_rules_select on public.bonus_rules for select to authenticated using (app.can('payroll'));
create policy bonus_rules_insert on public.bonus_rules for insert to authenticated with check (app.can('payroll', true));
create policy bonus_rules_update on public.bonus_rules for update to authenticated
  using (app.can('payroll', true)) with check (app.can('payroll', true));
create policy payroll_adjustments_select on public.payroll_adjustments for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null) or app.can('payroll'));
create policy payroll_adjustments_insert on public.payroll_adjustments for insert to authenticated
  with check (app.can('payroll', true) and created_by = (select auth.uid()));
create policy payroll_adjustments_delete on public.payroll_adjustments for delete to authenticated
  using (app.can('payroll', true));
create policy payroll_lines_select on public.payroll_lines for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null) or app.can('payroll'));
create policy payslips_select on public.payslips for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null) or app.can('payroll'));
create policy payslips_update on public.payslips for update to authenticated
  using (app.can('payroll', true)) with check (app.can('payroll', true));

revoke all on public.agent_rates, public.bonus_rules, public.payroll_adjustments, public.payroll_lines,
              public.payslips, public.agent_rate_now from anon, authenticated;
grant select on public.agent_rates, public.bonus_rules, public.payroll_adjustments, public.payroll_lines,
                public.payslips, public.agent_rate_now to authenticated;
grant insert (name, kind, metric_id, amount_egp) on public.bonus_rules to authenticated;
grant update (name, amount_egp, is_active) on public.bonus_rules to authenticated;
grant insert (agent_id, period_start, kind, amount_egp, note) on public.payroll_adjustments to authenticated;
grant delete on public.payroll_adjustments to authenticated;
grant update (emailed_at) on public.payslips to authenticated;
-- agent_pay lost its rate column; what is left to set directly is the payout method.
revoke insert, update on public.agent_pay from authenticated;
grant insert (agent_id, payout_method) on public.agent_pay to authenticated;
grant update (payout_method) on public.agent_pay to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function
  public.payroll_overview(date), public.my_pay(date), public.set_agent_rate(uuid, numeric, boolean),
  public.approve_payroll(uuid, date), public.reopen_payroll(uuid, date), public.mark_paid(uuid, date, text, date)
  from public, anon;
grant execute on function
  public.payroll_overview(date), public.my_pay(date), public.set_agent_rate(uuid, numeric, boolean),
  public.approve_payroll(uuid, date), public.reopen_payroll(uuid, date), public.mark_paid(uuid, date, text, date)
  to authenticated;
