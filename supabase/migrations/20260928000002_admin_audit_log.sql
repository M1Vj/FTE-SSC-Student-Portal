-- Private, append-only audit history populated atomically by the covered-table
-- triggers in 20260928000004_admin_audit_triggers.sql.
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor text not null check (length(btrim(actor)) > 0),
  action text not null check (length(btrim(action)) > 0),
  entity_type text not null check (length(btrim(entity_type)) > 0),
  entity_id text,
  "before" jsonb,
  "after" jsonb,
  request_id text
);

create index if not exists admin_audit_log_occurred_at_idx
  on public.admin_audit_log (occurred_at desc);
create index if not exists admin_audit_log_entity_idx
  on public.admin_audit_log (entity_type, entity_id, occurred_at desc);
create index if not exists admin_audit_log_request_id_idx
  on public.admin_audit_log (request_id)
  where request_id is not null;

alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from public, anon, authenticated, service_role;
grant select, insert on table public.admin_audit_log to service_role;

-- A second guard prevents accidental mutation if a future grant is widened.
create or replace function public.reject_admin_audit_log_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'admin_audit_log is append-only';
end;
$$;

revoke all on function public.reject_admin_audit_log_mutation()
  from public, anon, authenticated, service_role;

drop trigger if exists admin_audit_log_reject_mutation on public.admin_audit_log;
create trigger admin_audit_log_reject_mutation
  before update or delete on public.admin_audit_log
  for each row execute function public.reject_admin_audit_log_mutation();
