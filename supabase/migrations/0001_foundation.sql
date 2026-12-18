-- Victory Sync OS, phase 1: users, roles, permissions, settings, audit log.
-- Every table has row level security. Nothing is granted to the anon role.

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.user_role as enum
  ('owner', 'manager', 'finance', 'team_lead', 'agent', 'client_viewer');

create type public.user_status as enum ('active', 'paused', 'removed');

create type public.app_area as enum
  ('agents', 'hours', 'payroll', 'activity', 'hiring',
   'clients', 'sales', 'billing', 'reports', 'metrics', 'users');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users (id) on delete restrict,
  email          text not null unique check (email = lower(email)),
  full_name      text not null check (length(trim(full_name)) > 0),
  role           public.user_role not null,
  status         public.user_status not null default 'active',
  invited_by     uuid references public.profiles (id),
  invited_at     timestamptz not null default now(),
  first_login_at timestamptz,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index profiles_role_status_idx on public.profiles (role, status);

create table public.role_default_permissions (
  role     public.user_role not null,
  area     public.app_area not null,
  can_view boolean not null default false,
  can_edit boolean not null default false,
  primary key (role, area),
  check (can_view or not can_edit)
);

create table public.user_permissions (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  area       public.app_area not null,
  can_view   boolean not null default false,
  can_edit   boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, area),
  check (can_view or not can_edit)
);

-- One row only.
create table public.settings (
  id                        boolean primary key default true check (id),
  company_name              text not null default 'Victory Sync LLC',
  timezone                  text not null default 'Africa/Cairo',
  pay_period_anchor         date not null default date '2026-12-15',
  pay_period_days           integer not null default 14 check (pay_period_days between 1 and 62),
  workdays                  smallint[] not null default '{1,2,3,4,5}'
                              check (workdays <@ array[1,2,3,4,5,6,7]::smallint[] and cardinality(workdays) > 0),
  default_daily_limit_hours numeric(4, 2) not null default 8
                              check (default_daily_limit_hours > 0 and default_daily_limit_hours <= 24),
  egp_per_usd               numeric(12, 4) check (egp_per_usd is null or egp_per_usd > 0),
  email_from_name           text not null default 'Victory Sync',
  email_from_address        text not null default 'info@victorysync.com',
  updated_at                timestamptz not null default now()
);
insert into public.settings (id) values (true);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_email text,
  action      text not null check (action in ('insert', 'update', 'delete')),
  table_name  text not null,
  row_id      text,
  before      jsonb,
  after       jsonb
);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_row_idx on public.audit_log (table_name, row_id, at desc);

-- Login code rate limiting. Server only (service role); no policies on purpose.
create table public.auth_code_requests (
  id           bigint generated always as identity primary key,
  email        text not null,
  requested_at timestamptz not null default now()
);
create index auth_code_requests_email_idx on public.auth_code_requests (email, requested_at desc);

-- ---------------------------------------------------------------------------
-- Permission helpers (used by policies)
-- ---------------------------------------------------------------------------
create function app.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.status = 'active';
$$;

create function app.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() = 'owner', false);
$$;

-- True when the signed-in user is active and may view (or edit) the area.
-- The owner can always do everything.
create function app.can(p_area public.app_area, p_edit boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.role = 'owner' or exists (
      select 1 from public.user_permissions up
      where up.user_id = p.id and up.area = p_area
        and case when p_edit then up.can_edit else up.can_view end)
    from public.profiles p
    where p.id = auth.uid() and p.status = 'active'
  ), false);
$$;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create function app.audit() returns trigger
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
    coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'user_id', v_row ->> 'role', v_row ->> 'area')),
    v_before,
    v_after
  );
  return null;
end;
$$;

create function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profile rules
-- ---------------------------------------------------------------------------
create function app.profiles_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_owner boolean := app.is_owner();
begin
  if tg_op = 'INSERT' then
    if v_actor is not null then
      new.invited_by := v_actor;
      if not v_owner and new.role = 'owner' then
        raise exception 'Only the owner can add another owner';
      end if;
    end if;
    return new;
  end if;

  -- Login timestamps only (touch_login): nothing else to check.
  if new.email = old.email and new.full_name = old.full_name
     and new.role = old.role and new.status = old.status
     and new.invited_by is not distinct from old.invited_by then
    return new;
  end if;

  if new.id <> old.id then
    raise exception 'A user id cannot change';
  end if;

  -- v_actor is null for server jobs and setup scripts using the service role.
  if v_actor is not null then
    if new.email <> old.email then
      raise exception 'A login email cannot be changed. Remove the user and invite the new address';
    end if;
    if not v_owner then
      if old.role = 'owner' or new.role = 'owner' then
        raise exception 'Only the owner can change an owner';
      end if;
      if new.role <> old.role then
        raise exception 'Only the owner can change a role';
      end if;
      if old.id = v_actor then
        raise exception 'You cannot change your own login';
      end if;
    end if;
  end if;

  if old.role = 'owner' and old.status = 'active'
     and (new.role <> 'owner' or new.status <> 'active')
     and not exists (
       select 1 from public.profiles p
       where p.role = 'owner' and p.status = 'active' and p.id <> old.id) then
    raise exception 'There must always be at least one active owner';
  end if;

  return new;
end;
$$;

create function app.seed_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    delete from public.user_permissions where user_id = new.id;
  end if;
  insert into public.user_permissions (user_id, area, can_view, can_edit)
  select new.id, d.area, d.can_view, d.can_edit
  from public.role_default_permissions d
  where d.role = new.role;
  return null;
end;
$$;

-- Hard limits that no switch can override:
-- agents and client viewers only ever see their own data, team leads never see pay.
create function app.permissions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
begin
  select p.role into v_role from public.profiles p where p.id = new.user_id;
  if v_role in ('agent', 'client_viewer') and (new.can_view or new.can_edit) then
    raise exception 'Agents and client viewers only see their own data';
  end if;
  if v_role = 'team_lead' and new.area = 'payroll' and (new.can_view or new.can_edit) then
    raise exception 'Team leads never see pay';
  end if;
  if tg_op = 'INSERT' or new.can_view <> old.can_view or new.can_edit <> old.can_edit then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

create function app.settings_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Raises "time zone ... not recognized" for a bad name.
  perform now() at time zone new.timezone;
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger profiles_guard before insert or update on public.profiles
  for each row execute function app.profiles_guard();
create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();
create trigger profiles_seed_insert after insert on public.profiles
  for each row execute function app.seed_permissions();
create trigger profiles_seed_role after update of role on public.profiles
  for each row when (old.role is distinct from new.role)
  execute function app.seed_permissions();
create trigger permissions_guard before insert or update on public.user_permissions
  for each row execute function app.permissions_guard();
create trigger settings_guard before insert or update on public.settings
  for each row execute function app.settings_guard();

create trigger audit after insert or update or delete on public.profiles
  for each row execute function app.audit();
create trigger audit after insert or update or delete on public.user_permissions
  for each row execute function app.audit();
create trigger audit after insert or update or delete on public.role_default_permissions
  for each row execute function app.audit();
create trigger audit after insert or update or delete on public.settings
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------
create function public.touch_login() returns void
language sql security definer set search_path = '' as $$
  update public.profiles
  set last_login_at = now(), first_login_at = coalesce(first_login_at, now())
  where id = auth.uid() and status = 'active';
$$;

-- The few company settings every signed-in user needs (no exchange rate).
create function public.company_basics()
returns table (
  company_name text, timezone text, pay_period_anchor date, pay_period_days integer,
  workdays smallint[], default_daily_limit_hours numeric)
language sql stable security definer set search_path = '' as $$
  select s.company_name, s.timezone, s.pay_period_anchor, s.pay_period_days,
         s.workdays, s.default_daily_limit_hours
  from public.settings s
  where app.my_role() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Default permissions per role
-- ---------------------------------------------------------------------------
insert into public.role_default_permissions (role, area, can_view, can_edit)
select r.role, a.area,
  case r.role
    when 'owner'     then true
    when 'manager'   then a.area in ('agents', 'hours', 'activity', 'hiring', 'clients')
    when 'finance'   then a.area in ('payroll', 'billing')
    when 'team_lead' then a.area in ('hours', 'activity')
    else false
  end,
  case r.role
    when 'owner'   then true
    when 'manager' then a.area in ('agents', 'hours', 'activity', 'hiring', 'clients')
    when 'finance' then a.area in ('payroll', 'billing')
    else false
  end
from unnest(enum_range(null::public.user_role)) as r(role)
cross join unnest(enum_range(null::public.app_area)) as a(area);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles                 enable row level security;
alter table public.user_permissions         enable row level security;
alter table public.role_default_permissions enable row level security;
alter table public.settings                 enable row level security;
alter table public.audit_log                enable row level security;
alter table public.auth_code_requests       enable row level security;

-- profiles: your own row, or everyone if you may view Users. No deletes: history is kept.
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or app.can('users'));
create policy profiles_insert on public.profiles for insert to authenticated
  with check (app.can('users', true));
create policy profiles_update on public.profiles for update to authenticated
  using (app.can('users', true)) with check (app.can('users', true));

-- user_permissions: only the owner changes switches.
create policy user_permissions_select on public.user_permissions for select to authenticated
  using (user_id = (select auth.uid()) or app.can('users'));
create policy user_permissions_insert on public.user_permissions for insert to authenticated
  with check (app.is_owner());
create policy user_permissions_update on public.user_permissions for update to authenticated
  using (app.is_owner()) with check (app.is_owner());
create policy user_permissions_delete on public.user_permissions for delete to authenticated
  using (app.is_owner());

create policy role_defaults_select on public.role_default_permissions for select to authenticated
  using (app.can('users'));
create policy role_defaults_update on public.role_default_permissions for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- settings: contains the exchange rate, so management only. Owner edits.
create policy settings_select on public.settings for select to authenticated
  using (app.my_role() in ('owner', 'manager', 'finance'));
create policy settings_update on public.settings for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- audit_log: owner reads. Nobody writes directly; only the audit trigger does.
create policy audit_log_select on public.audit_log for select to authenticated
  using (app.is_owner());

-- ---------------------------------------------------------------------------
-- Grants. Nothing for anon.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
-- Column grants: only the fields a person may set. Login timestamps, invited_by
-- and updated_at are written by triggers and functions only.
grant select on public.profiles to authenticated;
grant insert (id, email, full_name, role) on public.profiles to authenticated;
grant update (full_name, role, status) on public.profiles to authenticated;
grant select, delete on public.user_permissions to authenticated;
grant insert (user_id, area, can_view, can_edit) on public.user_permissions to authenticated;
grant update (can_view, can_edit) on public.user_permissions to authenticated;
grant select on public.role_default_permissions to authenticated;
grant update (can_view, can_edit) on public.role_default_permissions to authenticated;
grant select on public.settings to authenticated;
grant update (company_name, timezone, pay_period_anchor, pay_period_days, workdays,
              default_daily_limit_hours, egp_per_usd, email_from_name, email_from_address)
  on public.settings to authenticated;
grant select on public.audit_log to authenticated;

grant usage on schema app to authenticated, service_role;
revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;

revoke execute on function public.touch_login() from public, anon;
revoke execute on function public.company_basics() from public, anon;
grant execute on function public.touch_login() to authenticated;
grant execute on function public.company_basics() to authenticated, service_role;
