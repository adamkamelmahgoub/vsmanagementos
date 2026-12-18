-- Victory Sync OS: the sales pipeline with caller commission, and hiring.

create type public.deal_stage as enum ('new_lead', 'audit_booked', 'proposal_sent', 'won', 'lost');
create type public.candidate_stage as enum ('applied', 'interview', 'trial', 'hired', 'rejected');

create table public.deals (
  id                uuid primary key default gen_random_uuid(),
  company           text not null check (length(trim(company)) > 0),
  contact_name      text,
  contact_email     text,
  monthly_value_usd numeric(12, 2) not null default 0 check (monthly_value_usd >= 0),
  stage             public.deal_stage not null default 'new_lead',
  -- The caller who earns commission if the deal is won.
  caller_id         uuid references public.profiles (id),
  notes             text,
  won_on            date,
  client_id         uuid references public.clients (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index deals_stage_idx on public.deals (stage);

create table public.sales_activity (
  caller_id     uuid not null references public.profiles (id),
  business_date date not null,
  dials         integer not null default 0 check (dials >= 0),
  meetings      integer not null default 0 check (meetings >= 0),
  primary key (caller_id, business_date)
);

create table public.commissions (
  id         uuid primary key default gen_random_uuid(),
  deal_id    uuid not null unique references public.deals (id) on delete restrict,
  caller_id  uuid not null references public.profiles (id),
  percent    numeric(5, 2) not null,
  amount_usd numeric(12, 2) not null,
  is_paid    boolean not null default false,
  paid_on    date,
  created_at timestamptz not null default now()
);

create table public.candidates (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null check (length(trim(full_name)) > 0),
  email      text,
  phone      text,
  role       text not null default 'Agent',
  stage      public.candidate_stage not null default 'applied',
  stage_date date not null default current_date,
  notes      text,
  -- Set when the candidate is hired and their agent profile exists.
  agent_id   uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A deal becomes won only through win_deal(), and stays won.
create function app.deals_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.stage = 'won' then raise exception 'A won deal cannot be deleted'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.stage = 'won'
     and (new.stage, new.monthly_value_usd, new.caller_id) is distinct from (old.stage, old.monthly_value_usd, old.caller_id) then
    raise exception 'A won deal cannot be changed';
  end if;
  if new.stage = 'won' and (tg_op = 'INSERT' or old.stage <> 'won')
     and coalesce(current_setting('app.winning', true), '') <> '1' then
    raise exception 'Use Mark as won to win a deal';
  end if;
  return new;
end;
$$;
create trigger deals_guard before insert or update or delete on public.deals for each row execute function app.deals_guard();

create function app.candidates_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.stage = 'hired' and new.stage <> 'hired' then
    raise exception 'This person is already hired. Manage them under Agents';
  end if;
  if new.stage = 'hired' and new.agent_id is null then
    raise exception 'Hiring someone creates their agent profile first';
  end if;
  if tg_op = 'INSERT' or new.stage <> old.stage then
    new.stage_date := app.business_date(now());
  end if;
  return new;
end;
$$;
create trigger candidates_guard before insert or update on public.candidates for each row execute function app.candidates_guard();

create trigger deals_touch before update on public.deals for each row execute function app.touch_updated_at();
create trigger candidates_touch before update on public.candidates for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.deals for each row execute function app.audit();
create trigger audit after insert or update or delete on public.sales_activity for each row execute function app.audit();
create trigger audit after insert or update or delete on public.commissions for each row execute function app.audit();
create trigger audit after insert or update or delete on public.candidates for each row execute function app.audit();

-- Winning a deal creates the client and works out the caller's commission:
-- a share (10% unless Settings says otherwise) of the client's first month.
create function public.win_deal(p_deal uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_deal    public.deals;
  v_client  uuid;
  v_percent numeric;
begin
  if not app.can('sales', true) then
    raise exception 'You cannot change deals';
  end if;
  select * into v_deal from public.deals d where d.id = p_deal for update;
  if not found then raise exception 'No such deal'; end if;
  if v_deal.stage = 'won' then raise exception 'This deal is already won'; end if;

  select c.id into v_client from public.clients c where lower(c.name) = lower(trim(v_deal.company));
  if v_client is null then
    insert into public.clients (name) values (trim(v_deal.company)) returning id into v_client;
    update public.client_details
    set contact_name = v_deal.contact_name, contact_email = v_deal.contact_email
    where client_id = v_client;
  end if;

  perform set_config('app.winning', '1', true);
  update public.deals set stage = 'won', won_on = app.business_date(now()), client_id = v_client where id = p_deal;
  perform set_config('app.winning', '', true);

  if v_deal.caller_id is not null then
    select s.commission_percent into v_percent from public.settings s;
    insert into public.commissions (deal_id, caller_id, percent, amount_usd)
    values (p_deal, v_deal.caller_id, v_percent, round(v_deal.monthly_value_usd * v_percent / 100, 2));
  end if;
  return v_client;
end;
$$;

create function public.pay_commission(p_commission uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can('sales', true) then
    raise exception 'You cannot change commissions';
  end if;
  update public.commissions set is_paid = true, paid_on = app.business_date(now())
  where id = p_commission and not is_paid;
  if not found then raise exception 'Already paid'; end if;
end;
$$;

alter table public.deals          enable row level security;
alter table public.sales_activity enable row level security;
alter table public.commissions    enable row level security;
alter table public.candidates     enable row level security;

create policy deals_select on public.deals for select to authenticated using (app.can('sales'));
create policy deals_insert on public.deals for insert to authenticated with check (app.can('sales', true));
create policy deals_update on public.deals for update to authenticated
  using (app.can('sales', true)) with check (app.can('sales', true));
create policy deals_delete on public.deals for delete to authenticated using (app.can('sales', true));
create policy sales_activity_select on public.sales_activity for select to authenticated using (app.can('sales'));
create policy sales_activity_insert on public.sales_activity for insert to authenticated with check (app.can('sales', true));
create policy sales_activity_update on public.sales_activity for update to authenticated
  using (app.can('sales', true)) with check (app.can('sales', true));
create policy commissions_select on public.commissions for select to authenticated using (app.can('sales'));
create policy candidates_select on public.candidates for select to authenticated using (app.can('hiring'));
create policy candidates_insert on public.candidates for insert to authenticated with check (app.can('hiring', true));
create policy candidates_update on public.candidates for update to authenticated
  using (app.can('hiring', true)) with check (app.can('hiring', true));

-- People who run Hiring can create the agent profile for someone they hire.
drop policy profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated
  with check (app.can('users', true)
              or (role = 'agent' and app.my_role() <> 'team_lead'
                  and (app.can('agents', true) or app.can('hiring', true))));
-- Callers can be picked by people who run Sales.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or app.can('users')
         or (role = 'agent' and app.sees_agent_any(id))
         or (role = 'team_lead' and app.can('agents'))
         or (role in ('owner', 'manager', 'team_lead', 'agent') and status <> 'removed' and app.can('sales')));

revoke all on public.deals, public.sales_activity, public.commissions, public.candidates from anon, authenticated;
grant select on public.deals, public.sales_activity, public.commissions, public.candidates to authenticated;
grant insert (company, contact_name, contact_email, monthly_value_usd, stage, caller_id, notes) on public.deals to authenticated;
grant update (company, contact_name, contact_email, monthly_value_usd, stage, caller_id, notes) on public.deals to authenticated;
grant delete on public.deals to authenticated;
grant insert (caller_id, business_date, dials, meetings) on public.sales_activity to authenticated;
grant update (dials, meetings) on public.sales_activity to authenticated;
grant insert (full_name, email, phone, role, stage, notes) on public.candidates to authenticated;
grant update (full_name, email, phone, role, stage, notes, agent_id) on public.candidates to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function public.win_deal(uuid), public.pay_commission(uuid) from public, anon;
grant execute on function public.win_deal(uuid), public.pay_commission(uuid) to authenticated;
