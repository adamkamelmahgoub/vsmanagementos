-- "Save or update" writes set every column they send, including the key they match on, so the
-- key columns need update rights too. Without them these saves were refused: an agent's pay,
-- a caller's sales activity, and a user's access switches. Row level security is unchanged:
-- the same people as before may write these rows.
grant update (agent_id) on public.agent_pay to authenticated;
grant update (caller_id, business_date) on public.sales_activity to authenticated;
grant update (user_id, area) on public.user_permissions to authenticated;
