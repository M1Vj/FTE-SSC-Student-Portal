-- 20261005000001_shared_primary_admin.sql
-- Shared primary (super-admin) accounts, separate from officer admin_accounts.
-- Officer setup/role APIs cannot grant super-admin status: this table is the
-- only source of primary council-admin identity. Service-role only, RLS with
-- no anon/authenticated policies. Reapplying is safe. No real credentials or
-- hashes are stored in this migration.

create table if not exists public.admin_primary_accounts (
  id uuid primary key default gen_random_uuid(),
  council_id text not null references public.councils (id) on delete cascade,
  username text not null,
  email text,
  password_hash text not null,
  active boolean not null default true,
  session_epoch integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (username ~ '^[A-Za-z0-9._-]{1,64}$'),
  check (password_hash ~ '^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$'),
  check (session_epoch >= 1),
  check (email is null or length(btrim(email)) > 0),
  unique (council_id, username)
);

-- Case-insensitive email uniqueness where an email is present. Two nulls never
-- conflict; two equal emails (after lower+trim in the app) conflict per council.
create unique index if not exists admin_primary_accounts_council_email_idx
  on public.admin_primary_accounts (council_id, lower(btrim(email)))
  where email is not null;

create index if not exists admin_primary_accounts_council_id_idx
  on public.admin_primary_accounts (council_id);

alter table public.admin_primary_accounts enable row level security;

revoke all on table public.admin_primary_accounts
  from public, anon, authenticated, service_role;

grant select, insert, update, delete on table public.admin_primary_accounts
  to service_role;

-- updated_at maintenance: every update stamps the row so compare-and-swap
-- predicates on updated_at are reliable.
create or replace function public.set_admin_primary_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists admin_primary_accounts_updated_at on public.admin_primary_accounts;

create trigger admin_primary_accounts_updated_at
  before update on public.admin_primary_accounts
  for each row
  execute function public.set_admin_primary_updated_at();

-- Atomic session-epoch bump for logout/revoke. A single UPDATE ... +1 means
-- concurrent revocations serialize and never overwrite/lose an invalidation.
-- Service-role only: no anon/authenticated execution.
create or replace function public.admin_bump_primary_session_epoch(
  p_council_id text,
  p_username text
)
returns table (
  id uuid,
  session_epoch integer,
  updated_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  update public.admin_primary_accounts
  set session_epoch = session_epoch + 1
  where council_id = p_council_id
    and username = p_username
    and active = true
  returning
    admin_primary_accounts.id,
    admin_primary_accounts.session_epoch,
    admin_primary_accounts.updated_at;
$$;

revoke all on function public.set_admin_primary_updated_at()
  from public, anon, authenticated;

revoke all on function public.admin_bump_primary_session_epoch(text, text)
  from public, anon, authenticated;

grant execute on function public.admin_bump_primary_session_epoch(text, text)
  to service_role;
