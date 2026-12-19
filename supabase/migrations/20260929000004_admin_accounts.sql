-- DAL3b adds officer admin accounts (lane DAL3b).
-- Super admins stay env-configured; officers sign in with email + password and
-- hold a subset of AdminSection values (dashboard always included).
-- officer_id is plain text on purpose: public.officers uses the composite key
-- (term_id, id), so a declarative FK is impossible; the app checks existence.
-- RLS is enabled with NO anon/authenticated policies: service role only.
-- Grants follow the existing explicit-grants style. Reapplying is safe.

create table if not exists public.admin_accounts (
  id uuid primary key default gen_random_uuid(),
  council_id text not null references public.councils (id) on delete cascade,
  officer_id text,
  email text not null,
  password_hash text,
  sections text[] not null default '{dashboard}',
  active boolean not null default true,
  session_epoch integer not null default 1,
  setup_token_hash text,
  setup_expires_at timestamptz,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(btrim(email)) > 0),
  check (session_epoch >= 1),
  unique (council_id, email)
);

create index if not exists admin_accounts_council_id_idx
  on public.admin_accounts (council_id);

alter table public.admin_accounts enable row level security;

revoke all on table public.admin_accounts
  from public, anon, authenticated, service_role;

grant select, insert, update, delete on table public.admin_accounts
  to service_role;
