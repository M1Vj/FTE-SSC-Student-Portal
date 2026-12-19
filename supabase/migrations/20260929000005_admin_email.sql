-- DAL3b adds email settings on admin_settings plus the encrypted key vault
-- (lane DAL3b). The Resend API key lives only in admin_secrets ciphertext;
-- readers get { configured, last4 }. ask_email_on_feedback defaults to true
-- because the public feedback form shows the email field today.
-- RLS is enabled with NO anon/authenticated policies: service role only.
-- Grants follow the existing explicit-grants style. Reapplying is safe.

alter table public.admin_settings
  add column if not exists email_from text not null default '';

alter table public.admin_settings
  add column if not exists email_notify_to text[] not null default '{}';

alter table public.admin_settings
  add column if not exists notify_on_feedback boolean not null default false;

alter table public.admin_settings
  add column if not exists allow_email_replies boolean not null default false;

alter table public.admin_settings
  add column if not exists ask_email_on_feedback boolean not null default true;

create table if not exists public.admin_secrets (
  name text primary key,
  ciphertext text not null,
  iv text not null,
  tag text not null,
  updated_at timestamptz not null default now(),
  check (length(btrim(name)) > 0)
);

alter table public.admin_secrets enable row level security;

revoke all on table public.admin_secrets
  from public, anon, authenticated, service_role;

grant select, insert, update, delete on table public.admin_secrets
  to service_role;
