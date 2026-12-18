-- Victory Sync OS: invoices. Built from the same clocked hours that run payroll.

create type public.invoice_status as enum ('draft', 'sent', 'paid', 'void');
create sequence public.invoice_number_seq start 1001;

create table public.invoices (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique default ('VS-' || nextval('public.invoice_number_seq')),
  client_id    uuid not null references public.clients (id) on delete restrict,
  period_start date not null,
  period_end   date not null,
  status       public.invoice_status not null default 'draft',
  issued_on    date,
  due_on       date,
  sent_at      timestamptz,
  sent_to      text[],
  paid_on      date,
  paid_note    text,
  notes        text,
  total_usd    numeric(12, 2) not null default 0,
  created_by   uuid references public.profiles (id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index invoices_one_per_period_idx on public.invoices (client_id, period_start) where status <> 'void';

create table public.invoice_lines (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.invoices (id) on delete cascade,
  description text not null check (length(trim(description)) > 0),
  -- Set on the line that comes from clocked hours.
  hours       numeric(8, 2),
  rate_usd    numeric(10, 2),
  amount_usd  numeric(12, 2) not null,
  position    integer not null default 0
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id, position);

create function app.invoice_lines_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_invoice uuid;
begin
  if tg_op = 'DELETE' then v_invoice := old.invoice_id; else v_invoice := new.invoice_id; end if;
  -- When the invoice itself is being deleted its lines go with it.
  if exists (select 1 from public.invoices i where i.id = v_invoice and i.status <> 'draft') then
    raise exception 'Only a draft invoice can be changed';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger invoice_lines_guard before insert or update or delete on public.invoice_lines
  for each row execute function app.invoice_lines_guard();

create function app.invoice_total() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_invoice uuid;
begin
  if tg_op = 'DELETE' then v_invoice := old.invoice_id; else v_invoice := new.invoice_id; end if;
  update public.invoices i
  set total_usd = coalesce((select sum(l.amount_usd) from public.invoice_lines l where l.invoice_id = v_invoice), 0)
  where i.id = v_invoice;
  return null;
end;
$$;
create trigger invoice_total after insert or update or delete on public.invoice_lines
  for each row execute function app.invoice_total();

create function app.invoices_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only a draft invoice can be deleted. Void it instead'; end if;
    return old;
  end if;
  return new;
end;
$$;
create trigger invoices_guard before delete on public.invoices for each row execute function app.invoices_guard();

create trigger invoices_touch before update on public.invoices for each row execute function app.touch_updated_at();
create trigger audit after insert or update or delete on public.invoices for each row execute function app.audit();
create trigger audit after insert or update or delete on public.invoice_lines for each row execute function app.audit();

-- Creates the draft for a client and pay period, or refreshes its hours line.
create function public.build_invoice(p_client uuid, p_start date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_start   date := app.period_start(p_start);
  v_end     date := app.period_end(app.period_start(p_start));
  v_rate    numeric;
  v_seconds numeric;
  v_hours   numeric;
  v_id      uuid;
  v_status  public.invoice_status;
begin
  if not app.can('billing', true) then
    raise exception 'You cannot create invoices';
  end if;
  select d.bill_rate_usd into v_rate from public.client_details d where d.client_id = p_client;
  if v_rate is null then
    raise exception 'Set this client''s bill rate first';
  end if;
  select coalesce(sum(h.worked_seconds), 0) into v_seconds from public.shift_hours h
  where h.client_id = p_client and h.business_date between v_start and v_end and h.clock_out is not null;
  v_hours := round(v_seconds / 3600, 2);

  select i.id, i.status into v_id, v_status from public.invoices i
  where i.client_id = p_client and i.period_start = v_start and i.status <> 'void';
  if found and v_status <> 'draft' then
    raise exception 'That period is already invoiced';
  end if;
  if v_id is null then
    insert into public.invoices (client_id, period_start, period_end, created_by)
    values (p_client, v_start, v_end, auth.uid()) returning id into v_id;
  end if;
  delete from public.invoice_lines l where l.invoice_id = v_id and l.hours is not null;
  insert into public.invoice_lines (invoice_id, description, hours, rate_usd, amount_usd, position)
  values (v_id, 'Agent hours, ' || to_char(v_start, 'FMDD Mon') || ' to ' || to_char(v_end, 'FMDD Mon YYYY'),
          v_hours, v_rate, round(v_hours * v_rate, 2), 0);
  return v_id;
end;
$$;

create function public.mark_invoice_sent(p_invoice uuid, p_to text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := app.business_date(now());
begin
  if not app.can('billing', true) then
    raise exception 'You cannot send invoices';
  end if;
  update public.invoices i
  set status = 'sent', issued_on = v_today, sent_at = now(), sent_to = p_to,
      due_on = v_today + (select s.invoice_due_days from public.settings s)
  where i.id = p_invoice and i.status = 'draft' and i.total_usd > 0;
  if not found then raise exception 'Only a draft invoice with an amount can be sent'; end if;
end;
$$;

create function public.mark_invoice_paid(p_invoice uuid, p_paid_on date default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_on date := coalesce(p_paid_on, app.business_date(now()));
begin
  if not app.can('billing', true) then
    raise exception 'You cannot change invoices';
  end if;
  if v_on > app.business_date(now()) then
    raise exception 'The paid date cannot be in the future';
  end if;
  update public.invoices i set status = 'paid', paid_on = v_on, paid_note = nullif(trim(p_note), '')
  where i.id = p_invoice and i.status = 'sent';
  if not found then raise exception 'Only a sent invoice can be marked paid'; end if;
end;
$$;

create function public.void_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can('billing', true) then
    raise exception 'You cannot change invoices';
  end if;
  update public.invoices i set status = 'void' where i.id = p_invoice and i.status = 'sent';
  if not found then raise exception 'Only a sent invoice can be voided'; end if;
end;
$$;

alter table public.invoices      enable row level security;
alter table public.invoice_lines enable row level security;

create policy invoices_select on public.invoices for select to authenticated using (app.can('billing'));
create policy invoices_update on public.invoices for update to authenticated
  using (app.can('billing', true) and status = 'draft') with check (app.can('billing', true));
create policy invoices_delete on public.invoices for delete to authenticated using (app.can('billing', true));
create policy invoice_lines_select on public.invoice_lines for select to authenticated using (app.can('billing'));
create policy invoice_lines_insert on public.invoice_lines for insert to authenticated with check (app.can('billing', true));
create policy invoice_lines_update on public.invoice_lines for update to authenticated
  using (app.can('billing', true)) with check (app.can('billing', true));
create policy invoice_lines_delete on public.invoice_lines for delete to authenticated using (app.can('billing', true));

revoke all on public.invoices, public.invoice_lines from anon, authenticated;
revoke all on sequence public.invoice_number_seq from anon, authenticated;
grant select on public.invoices, public.invoice_lines to authenticated;
grant update (notes) on public.invoices to authenticated;
grant delete on public.invoices to authenticated;
grant insert (invoice_id, description, amount_usd, position) on public.invoice_lines to authenticated;
grant update (description, amount_usd) on public.invoice_lines to authenticated;
grant delete on public.invoice_lines to authenticated;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function public.build_invoice(uuid, date), public.mark_invoice_sent(uuid, text[]),
                           public.mark_invoice_paid(uuid, date, text), public.void_invoice(uuid) from public, anon;
grant execute on function public.build_invoice(uuid, date), public.mark_invoice_sent(uuid, text[]),
                          public.mark_invoice_paid(uuid, date, text), public.void_invoice(uuid) to authenticated;
