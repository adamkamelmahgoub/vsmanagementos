-- Victory Sync OS: the numbers behind the owner's daily summary email.
-- Runs for the scheduled sender only (service key); it has no signed-in user.

create function public.system_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today  date := app.business_date(now());
  v_start  date := app.period_start(app.business_date(now()));
  v_prev   date;
  v_out    jsonb;
begin
  v_prev := app.period_start(v_start - 1);
  select jsonb_build_object(
    'today', v_today,
    'period_start', v_start,
    'period_end', app.period_end(v_start),
    'company', (select s.company_name from public.settings s),
    'timezone', (select s.timezone from public.settings s),
    'agents', (select count(*) from public.agents a join public.profiles p on p.id = a.id where p.status = 'active'),
    'working_now', (select count(*) from public.shifts s where s.clock_out is null),
    'seconds_today', (select coalesce(sum(h.worked_seconds), 0) from public.shift_hours h where h.business_date = v_today),
    'seconds_period', (select coalesce(sum(h.worked_seconds), 0) from public.shift_hours h
                       where h.business_date between v_start and app.period_end(v_start)),
    'payroll_egp', (select coalesce(sum((app.payroll_row_for(a.id, v_start)).total_egp), 0)
                    from public.agents a join public.profiles p on p.id = a.id where p.status <> 'removed'),
    'pending_fixes', (select count(*) from public.time_corrections t where t.status = 'pending'),
    'missed_clock_outs', (select count(*) from public.shifts s where s.missed_clock_out),
    'payroll_to_approve', (select count(distinct h.agent_id) from public.shift_hours h
                           where h.business_date between v_prev and app.period_end(v_prev)
                             and not exists (select 1 from public.payroll_lines l
                                             where l.agent_id = h.agent_id and l.period_start = v_prev)),
    'payroll_to_pay', (select count(*) from public.payroll_lines l where l.status = 'approved'),
    'invoices_overdue', (select count(*) from public.invoices i where i.status = 'sent' and i.due_on < v_today),
    'invoices_to_send', (select count(distinct h.client_id) from public.shift_hours h
                         where h.client_id is not null and h.business_date between v_prev and app.period_end(v_prev)
                           and not exists (select 1 from public.invoices i
                                           where i.client_id = h.client_id and i.period_start = v_prev
                                             and i.status in ('sent', 'paid'))),
    'by_client', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'seconds', t.seconds) order by t.seconds desc)
                           from (select c.name, sum(h.worked_seconds) as seconds
                                 from public.shift_hours h join public.clients c on c.id = h.client_id
                                 where h.business_date = v_today group by c.name) t), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

revoke execute on function public.system_summary() from public, anon, authenticated;
grant execute on function public.system_summary() to service_role;

-- Who is signed in, their switches and the company basics, in one round trip.
-- Every screen starts with this, so it is kept to a single call.
create function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
                                          'status', p.status, 'client_id', p.client_id)
                from public.profiles p where p.id = auth.uid()),
    'permissions', coalesce((select jsonb_agg(jsonb_build_object('area', u.area, 'can_view', u.can_view, 'can_edit', u.can_edit))
                             from public.user_permissions u where u.user_id = auth.uid()), '[]'::jsonb),
    'basics', (select jsonb_build_object(
                 'company_name', s.company_name, 'timezone', s.timezone, 'pay_period_anchor', s.pay_period_anchor,
                 'pay_period_days', s.pay_period_days, 'workdays', s.workdays,
                 'default_daily_limit_hours', s.default_daily_limit_hours, 'idle_minutes', s.idle_minutes)
               from public.settings s where auth.uid() is not null));
$fn$;
revoke execute on function public.whoami() from public, anon;
grant execute on function public.whoami() to authenticated;
