-- One-time imports (the Excel hours log, a client's old results tracker).
-- Each imported row carries the id it had in its source, so running an import
-- again adds nothing. Only the server (service role) writes this column.

alter table public.shifts add column import_ref text;
create unique index shifts_import_ref_idx on public.shifts (import_ref);

alter table public.metric_entries add column import_ref text;
create unique index metric_entries_import_ref_idx on public.metric_entries (import_ref);

revoke all on public.shifts, public.metric_entries from anon;
