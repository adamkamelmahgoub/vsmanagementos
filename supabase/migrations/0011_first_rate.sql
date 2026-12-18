-- An agent's first hourly rate also covers hours worked before it was entered.
-- Without this, hours from before the rate existed (for example the imported hours log)
-- could never be approved for pay: there was no rate that applied to them and no way to add one.
-- Later rate changes are unaffected: they still start from their own period.
create or replace function app.rate_on(p_agent uuid, p_date date) returns numeric
language sql stable security definer set search_path = '' as $fn$
  select coalesce(
    (select r.hourly_rate_egp from public.agent_rates r
      where r.agent_id = p_agent and r.effective_from <= app.period_start(p_date)
      order by r.effective_from desc limit 1),
    (select r.hourly_rate_egp from public.agent_rates r
      where r.agent_id = p_agent
      order by r.effective_from asc limit 1));
$fn$;
