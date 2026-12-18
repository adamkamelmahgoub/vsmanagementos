-- Victory Sync OS: full client records, money per client, the client results
-- page (signed-in client viewers and the public no-login page) and scheduled reports.
--
-- What a client can ever reach is decided in one place: app.client_page().
-- It returns that one client's shared results and who is on shift. It never
-- returns pay, cost, profit, bill rates or anything about another client.

alter table public.settings
  add column idle_minutes       integer not null default 30 check (idle_minutes between 5 and 240),
  add column commission_percent numeric(5, 2) not null default 10 check (commission_percent between 0 and 100),
  add column invoice_due_days   integer not null default 14 check (invoice_due_days between 0 and 120);
grant update (idle_minutes, commission_percent, invoice_due_days) on public.settings to authenticated;

-- Company basics now also carry the idle limit, which Activity needs for every role.
drop function public.company_basics();
create function public.company_basics()
returns table (
  company_name text, timezone text, pay_period_anchor date, pay_period_days integer,
  workdays smallint[], default_daily_limit_hours numeric, idle_minutes integer)
language sql stable security definer set search_path = '' as $fn$
  select s.company_name, s.timezone, s.pay_period_anchor, s.pay_period_days,
         s.workdays, s.default_daily_limit_hours, s.idle_minutes
  from public.settings s
  where app.my_role() is not null;
$fn$;
revoke execute on function public.company_basics() from public, anon;
grant execute on function public.company_basics() to authenticated, service_role;

-- A client viewer belongs to one client.
alter table public.profiles add column client_id uuid references public.clients (id);
grant insert (client_id) on public.profiles to authenticated;
grant update (client_id) on public.profiles to authenticated;

create function app.my_client() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.client_id from public.profiles p
  where p.id = auth.uid() and p.status = 'active' and p.role = 'client_viewer';
$$;

-- ---------------------------------------------------------------------------
-- Client details. Kept apart from the client's name, which agents can read.
-- ---------------------------------------------------------------------------
create table public.client_details (
  client_id     uuid primary key references public.clients (id) on delete restrict,
  contact_name  text,
  contact_email text,
  service       text,
  bill_rate_usd numeric(10, 2) check (bill_rate_usd is null or bill_rate_usd >= 0),
  start_date    date,
  next_date     date,
  next_move     text,
  script_notes  text,
  -- The address of the no-login results page, for example "usp".
  public_slug   text unique check (public_slug is null or public_slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  public_page   boolean not null default false,
  updated_at    timestamptz not null default now(),
  check (not public_page or public_slug is not null)
);

create table public.client_tasks (
  id        uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  label     text not null check (length(trim(label)) > 0),
  is_done   boolean not null default false,
  position  integer not null default 0,
  created_at timestamptz not null default now()
);
create index client_tasks_client_idx on public.client_tasks (client_id, position);

create function app.client_setup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.client_details (client_id) values (new.id) on conflict do nothing;
  insert into public.client_tasks (client_id, label, position) values
    (new.id, 'Agreement signed', 1), (new.id, 'Tool access received', 2), (new.id, 'Script approved', 3),
    (new.id, 'Agents assigned', 4), (new.id, 'Metrics and daily report set', 5);
  return new;
end;
$$;
create trigger client_setup after insert on public.clients for each row execute function app.client_setup();

insert into public.client_details (client_id) select c.id from public.clients c;
insert into public.client_tasks (client_id, label, position)
select c.id, t.label, t.position from public.clients c
cross join (values ('Agreement signed', 1), ('Tool access received', 2), ('Script approved', 3),
                   ('Agents assigned', 4), ('Metrics and daily report set', 5)) as t (label, position);

create trigger client_details_touch before update on public.client_details for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.client_details for each row execute function app.audit();
create trigger audit after insert or update or delete on public.client_tasks for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Money per client. Cost and profit need Payroll as well, because they reveal pay.
-- ---------------------------------------------------------------------------
create function public.client_money(p_from date, p_to date)
returns table (client_id uuid, seconds numeric, bill_usd numeric, cost_egp numeric, cost_usd numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_pay boolean := app.can('payroll');
  v_fx  numeric;
begin
  if not (app.can('clients') or app.can('billing')) then
    raise exception 'You cannot see client money';
  end if;
  select s.egp_per_usd into v_fx from public.settings s;
  return query
    select h.client_id,
           sum(h.worked_seconds),
           round(sum(h.worked_seconds) / 3600 * max(d.bill_rate_usd), 2),
           case when v_pay then round(sum(h.worked_seconds / 3600 * coalesce(app.rate_on(h.agent_id, h.business_date), 0)), 2) end,
           case when v_pay and v_fx is not null
                then round(sum(h.worked_seconds / 3600 * coalesce(app.rate_on(h.agent_id, h.business_date), 0)) / v_fx, 2) end
    from public.shift_hours h
    left join public.client_details d on d.client_id = h.client_id
    where h.client_id is not null and h.business_date between p_from and p_to
    group by h.client_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The client results page
-- ---------------------------------------------------------------------------
create function app.client_page(p_client uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shown as (
    -- Metrics shared with the client, plus the inputs their formulas need.
    select m.*, m.show_client as shared from public.metric_definitions m
    where m.client_id = p_client and not m.is_archived
      and (m.show_client or exists (
        select 1 from public.metric_definitions c
        where c.client_id = p_client and c.show_client and not c.is_archived
          and c.formula ~ ('\m' || m.key || '\M')))
  )
  select jsonb_build_object(
    'client', (select c.name from public.clients c where c.id = p_client),
    'today', app.business_date(now()),
    'timezone', (select s.timezone from public.settings s),
    'company', (select s.company_name from public.settings s),
    'metrics', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'key', m.key, 'name', m.name, 'kind', m.kind, 'fill', m.fill, 'formula', m.formula,
        'target_day', m.target_day, 'target_week', m.target_week, 'target_month', m.target_month,
        'dimensions', m.dimensions, 'shared', m.shared) order by m.position, m.name) from shown m), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
        'metric_id', t.metric_id, 'date', t.business_date, 'dims', t.dims, 'value', t.value))
      from (select e.metric_id, e.business_date, e.dims, sum(e.value) as value
            from public.metric_entries e join shown m on m.id = e.metric_id
            where e.business_date between p_from and p_to
            group by e.metric_id, e.business_date, e.dims) t), '[]'::jsonb),
    'live', coalesce((select jsonb_agg(jsonb_build_object(
        'name', split_part(p.full_name, ' ', 1), 'since', h.clock_in, 'on_break', h.on_break) order by h.clock_in)
      from public.shift_hours h join public.profiles p on p.id = h.agent_id
      where h.client_id = p_client and h.clock_out is null), '[]'::jsonb));
$$;

-- No login. Works only for a client whose public page is switched on.
create function public.public_client_page(p_slug text, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.client_page(d.client_id, greatest(p_from, p_to - 400), p_to)
  from public.client_details d join public.clients c on c.id = d.client_id
  where d.public_slug = lower(p_slug) and d.public_page and c.is_active;
$$;

-- A signed-in client viewer: their own client only.
create function public.my_client_page(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.client_page(app.my_client(), greatest(p_from, p_to - 400), p_to)
  where app.my_client() is not null;
$$;

-- Staff: the same page for any client, to preview it and to build reports.
create function public.client_page_for(p_client uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not (app.can('clients') or app.can('reports')) then
    raise exception 'You cannot see client results';
  end if;
  return app.client_page(p_client, p_from, p_to);
end;
$fn$;

-- The scheduled sender (service key only): it has no signed-in user.
create function public.system_client_page(p_client uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select app.client_page(p_client, p_from, p_to);
$fn$;

-- ---------------------------------------------------------------------------
-- Scheduled reports
-- ---------------------------------------------------------------------------
create type public.report_kind as enum ('client_daily', 'owner_summary');

create table public.report_schedules (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) > 0),
  kind         public.report_kind not null,
  client_id    uuid references public.clients (id),
  recipients   text[] not null check (cardinality(recipients) between 1 and 20),
  -- Company time.
  send_time    time not null default '18:00',
  days         smallint[] not null default '{1,2,3,4,5}' check (days <@ array[1,2,3,4,5,6,7]::smallint[]),
  is_on        boolean not null default true,
  last_sent_on date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((kind = 'client_daily') = (client_id is not null))
);

create table public.report_sends (
  id            uuid primary key default gen_random_uuid(),
  schedule_id   uuid not null references public.report_schedules (id) on delete cascade,
  business_date date not null,
  recipients    text[] not null,
  subject       text not null,
  status        text not null check (status in ('sent', 'failed')),
  error         text,
  sent_by       uuid references public.profiles (id) default auth.uid(),
  sent_at       timestamptz not null default now()
);
create index report_sends_schedule_idx on public.report_sends (schedule_id, sent_at desc);

create trigger report_schedules_touch before update on public.report_schedules for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.report_schedules for each row execute function app.audit();
create trigger audit after insert or update or delete on public.report_sends for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.client_details   enable row level security;
alter table public.client_tasks     enable row level security;
alter table public.report_schedules enable row level security;
alter table public.report_sends     enable row level security;

drop policy clients_select on public.clients;
create policy clients_select on public.clients for select to authenticated
  using (app.my_role() in ('owner', 'manager', 'finance', 'team_lead')
         or id = app.my_client()
         or exists (select 1 from public.assignments a
                    where a.client_id = clients.id and a.agent_id = (select auth.uid())));

create policy client_details_select on public.client_details for select to authenticated
  using (app.can('clients') or app.can('billing'));
create policy client_details_update on public.client_details for update to authenticated
  using (app.can('clients', true)) with check (app.can('clients', true));
create policy client_tasks_select on public.client_tasks for select to authenticated using (app.can('clients'));
create policy client_tasks_insert on public.client_tasks for insert to authenticated with check (app.can('clients', true));
create policy client_tasks_update on public.client_tasks for update to authenticated
  using (app.can('clients', true)) with check (app.can('clients', true));
create policy client_tasks_delete on public.client_tasks for delete to authenticated using (app.can('clients', true));

create policy report_schedules_select on public.report_schedules for select to authenticated using (app.can('reports'));
create policy report_schedules_insert on public.report_schedules for insert to authenticated with check (app.can('reports', true));
create policy report_schedules_update on public.report_schedules for update to authenticated
  using (app.can('reports', true)) with check (app.can('reports', true));
create policy report_schedules_delete on public.report_schedules for delete to authenticated using (app.can('reports', true));
create policy report_sends_select on public.report_sends for select to authenticated using (app.can('reports'));
create policy report_sends_insert on public.report_sends for insert to authenticated
  with check (app.can('reports', true) and sent_by = (select auth.uid()));

revoke all on public.client_details, public.client_tasks, public.report_schedules, public.report_sends
  from anon, authenticated;
grant select on public.client_details, public.client_tasks, public.report_schedules, public.report_sends to authenticated;
grant update (contact_name, contact_email, service, bill_rate_usd, start_date, next_date, next_move,
              script_notes, public_slug, public_page) on public.client_details to authenticated;
grant insert (client_id, label, position) on public.client_tasks to authenticated;
grant update (label, is_done, position) on public.client_tasks to authenticated;
grant delete on public.client_tasks to authenticated;
grant insert (name, kind, client_id, recipients, send_time, days, is_on) on public.report_schedules to authenticated;
grant update (name, recipients, send_time, days, is_on) on public.report_schedules to authenticated;
grant delete on public.report_schedules to authenticated;
grant insert (schedule_id, business_date, recipients, subject, status, error) on public.report_sends to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function public.client_money(date, date), public.my_client_page(date, date),
                           public.public_client_page(text, date, date) from public, anon;
revoke execute on function public.client_page_for(uuid, date, date), public.system_client_page(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.client_money(date, date), public.my_client_page(date, date),
                          public.client_page_for(uuid, date, date) to authenticated;
grant execute on function public.system_client_page(uuid, date, date) to service_role;
-- The one thing the anon key can do in this database.
grant execute on function public.public_client_page(text, date, date) to anon, authenticated, service_role;
