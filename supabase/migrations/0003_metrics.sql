-- Victory Sync OS: the metrics engine.
-- Nothing about metrics is hardcoded. The owner defines every metric; each client
-- has its own set; agents see only the metrics for the client they are assigned to.
-- Every press of plus or minus is its own row, so the full history is kept and
-- gaps between entries can be used to spot idle time.

create type public.metric_scope as enum ('company', 'client', 'agent');
create type public.metric_kind as enum ('number', 'money', 'percent', 'duration');
create type public.metric_fill as enum ('agent', 'manager', 'calculated');

create table public.metric_definitions (
  id           uuid primary key default gen_random_uuid(),
  -- Short name used in formulas, for example "dials".
  key          text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  name         text not null check (length(trim(name)) > 0),
  scope        public.metric_scope not null default 'company',
  client_id    uuid references public.clients (id),
  agent_id     uuid references public.agents (id),
  kind         public.metric_kind not null default 'number',
  fill         public.metric_fill not null default 'agent',
  -- For calculated metrics, for example "appointments / conversations * 100".
  formula      text,
  target_day   numeric check (target_day is null or target_day >= 0),
  target_week  numeric check (target_week is null or target_week >= 0),
  target_month numeric check (target_month is null or target_month >= 0),
  -- Breakdowns, for example [{"key":"lead_source","label":"Lead source","options":["Hatch","LSA"]}].
  dimensions   jsonb not null default '[]'::jsonb check (jsonb_typeof(dimensions) = 'array'),
  show_agent   boolean not null default true,
  show_client  boolean not null default false,
  show_today   boolean not null default false,
  position     integer not null default 0,
  is_archived  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((scope = 'client') = (client_id is not null)),
  check ((scope = 'agent') = (agent_id is not null)),
  check ((fill = 'calculated') = (formula is not null))
);
create unique index metric_definitions_key_idx on public.metric_definitions
  (coalesce(client_id, agent_id, '00000000-0000-0000-0000-000000000000'::uuid), key) where not is_archived;
create index metric_definitions_client_idx on public.metric_definitions (client_id);

create table public.metric_entries (
  id            uuid primary key default gen_random_uuid(),
  metric_id     uuid not null references public.metric_definitions (id) on delete restrict,
  agent_id      uuid references public.agents (id),
  business_date date not null,
  -- A change, not a total. The value of a metric is the sum of its entries.
  value         numeric not null,
  dims          jsonb not null default '{}'::jsonb check (jsonb_typeof(dims) = 'object'),
  note          text,
  created_by    uuid references public.profiles (id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index metric_entries_metric_date_idx on public.metric_entries (metric_id, business_date);
create index metric_entries_agent_date_idx on public.metric_entries (agent_id, business_date);

create trigger metric_definitions_touch before update on public.metric_definitions
  for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.metric_definitions
  for each row execute function app.audit();
create trigger audit after insert or update or delete on public.metric_entries
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function app.agent_client(p_agent uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.client_id from public.assignments a where a.agent_id = p_agent and a.ended_on is null;
$$;

-- Is this metric part of this agent's set?
create function app.metric_for_agent(p_metric uuid, p_agent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.metric_definitions m
    where m.id = p_metric and not m.is_archived
      and (m.scope = 'company'
           or (m.scope = 'client' and m.client_id = app.agent_client(p_agent))
           or (m.scope = 'agent' and m.agent_id = p_agent)));
$$;

create function app.metric_total(p_metric uuid, p_agent uuid, p_date date, p_dims jsonb) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(e.value), 0) from public.metric_entries e
  where e.metric_id = p_metric and e.agent_id is not distinct from p_agent
    and e.business_date = p_date and e.dims = coalesce(p_dims, '{}'::jsonb);
$$;

-- ---------------------------------------------------------------------------
-- Entering numbers
-- ---------------------------------------------------------------------------
-- An agent's working day: the day of their open shift, otherwise today.
create function app.agent_day(p_agent uuid) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.business_date from public.shifts s where s.agent_id = p_agent and s.clock_out is null),
    app.business_date(now()));
$$;

create function public.log_metric(
  p_metric uuid, p_delta numeric, p_dims jsonb default '{}'::jsonb, p_note text default null) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := auth.uid();
  v_date  date;
  v_total numeric;
  v_dims  jsonb := coalesce(p_dims, '{}'::jsonb);
begin
  if app.my_role() is distinct from 'agent' then
    raise exception 'Only agents log their own numbers';
  end if;
  if not app.metric_for_agent(p_metric, v_me)
     or not exists (select 1 from public.metric_definitions m where m.id = p_metric and m.fill = 'agent' and m.show_agent) then
    raise exception 'That is not one of your numbers';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception 'Nothing to add';
  end if;
  v_date := app.agent_day(v_me);
  v_total := app.metric_total(p_metric, v_me, v_date, v_dims) + p_delta;
  if v_total < 0 then
    raise exception 'A number cannot go below zero';
  end if;
  insert into public.metric_entries (metric_id, agent_id, business_date, value, dims, note, created_by)
  values (p_metric, v_me, v_date, p_delta, v_dims, nullif(trim(p_note), ''), v_me);
  return v_total;
end;
$$;

-- Typing a total records the difference from what is already there.
create function public.set_metric_total(
  p_metric uuid, p_total numeric, p_dims jsonb default '{}'::jsonb, p_note text default null) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_delta numeric;
begin
  if p_total is null or p_total < 0 then
    raise exception 'A number cannot go below zero';
  end if;
  v_delta := p_total - app.metric_total(p_metric, auth.uid(), app.agent_day(auth.uid()), coalesce(p_dims, '{}'::jsonb));
  if v_delta = 0 then return p_total; end if;
  return public.log_metric(p_metric, v_delta, p_dims, p_note);
end;
$$;

-- Owner or manager entry: sets the total for a metric on a day, for an agent or for the whole metric.
create function public.enter_metric(
  p_metric uuid, p_agent uuid, p_date date, p_total numeric,
  p_dims jsonb default '{}'::jsonb, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_delta numeric;
  v_dims  jsonb := coalesce(p_dims, '{}'::jsonb);
begin
  if not (app.can('metrics', true) or (p_agent is not null and app.sees_agent(p_agent, 'activity', true))) then
    raise exception 'You cannot enter this number';
  end if;
  if not exists (select 1 from public.metric_definitions m
                 where m.id = p_metric and m.fill <> 'calculated' and not m.is_archived) then
    raise exception 'That metric cannot be entered by hand';
  end if;
  if p_total is null or p_total < 0 then
    raise exception 'A number cannot go below zero';
  end if;
  if p_date > app.business_date(now()) then
    raise exception 'That day has not happened yet';
  end if;
  v_delta := p_total - app.metric_total(p_metric, p_agent, p_date, v_dims);
  if v_delta = 0 then return; end if;
  insert into public.metric_entries (metric_id, agent_id, business_date, value, dims, note, created_by)
  values (p_metric, p_agent, p_date, v_delta, v_dims, nullif(trim(p_note), ''), auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading numbers. These run with the caller's permissions, so row level
-- security decides what is added up.
-- ---------------------------------------------------------------------------
create function public.metric_sums(p_from date, p_to date, p_by_day boolean default true, p_by_agent boolean default true)
returns table (metric_id uuid, agent_id uuid, business_date date, dims jsonb, value numeric)
language sql stable set search_path = '' as $$
  select e.metric_id,
         case when p_by_agent then e.agent_id end,
         case when p_by_day then e.business_date end,
         e.dims, sum(e.value)
  from public.metric_entries e
  where e.business_date between p_from and p_to
  group by 1, 2, 3, 4;
$$;

-- When each agent last logged a number on a day. Used to spot idle time.
create function public.last_entries(p_date date) returns table (agent_id uuid, last_at timestamptz)
language sql stable set search_path = '' as $$
  select e.agent_id, max(e.created_at) from public.metric_entries e
  where e.business_date = p_date and e.agent_id is not null group by 1;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.metric_definitions enable row level security;
alter table public.metric_entries enable row level security;

create policy metric_definitions_select on public.metric_definitions for select to authenticated
  using (app.my_role() in ('owner', 'manager', 'finance', 'team_lead')
         or (app.my_role() = 'agent' and show_agent and app.metric_for_agent(id, (select auth.uid()))));
create policy metric_definitions_insert on public.metric_definitions for insert to authenticated
  with check (app.can('metrics', true));
create policy metric_definitions_update on public.metric_definitions for update to authenticated
  using (app.can('metrics', true)) with check (app.can('metrics', true));

-- Entries: your own, or through Metrics, Clients, or Activity for the agents you reach.
create policy metric_entries_select on public.metric_entries for select to authenticated
  using ((agent_id = (select auth.uid()) and app.my_role() is not null)
         or app.can('metrics') or app.can('clients')
         or (agent_id is not null and (app.sees_agent(agent_id, 'activity') or app.sees_agent(agent_id, 'agents'))));

revoke all on public.metric_definitions, public.metric_entries from anon, authenticated;
grant select on public.metric_definitions, public.metric_entries to authenticated;
grant insert (key, name, scope, client_id, agent_id, kind, fill, formula, target_day, target_week, target_month,
              dimensions, show_agent, show_client, show_today, position)
  on public.metric_definitions to authenticated;
grant update (key, name, kind, fill, formula, target_day, target_week, target_month,
              dimensions, show_agent, show_client, show_today, position, is_archived)
  on public.metric_definitions to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function
  public.log_metric(uuid, numeric, jsonb, text), public.set_metric_total(uuid, numeric, jsonb, text),
  public.enter_metric(uuid, uuid, date, numeric, jsonb, text),
  public.metric_sums(date, date, boolean, boolean), public.last_entries(date)
  from public, anon;
grant execute on function
  public.log_metric(uuid, numeric, jsonb, text), public.set_metric_total(uuid, numeric, jsonb, text),
  public.enter_metric(uuid, uuid, date, numeric, jsonb, text),
  public.metric_sums(date, date, boolean, boolean), public.last_entries(date)
  to authenticated;
