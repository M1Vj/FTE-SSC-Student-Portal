-- DAL3a adds the private admin settings row (lane DAL3a).
-- RLS is enabled with NO anon/authenticated policies: service role only.
-- Grants follow the existing explicit-grants style. Reapplying is safe.

create table if not exists public.admin_settings (
  council_id text primary key references public.councils (id) on delete cascade,
  allow_corrections boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.admin_settings enable row level security;

revoke all on table public.admin_settings
  from public, anon, authenticated, service_role;

grant select, insert, update on table public.admin_settings
  to service_role;