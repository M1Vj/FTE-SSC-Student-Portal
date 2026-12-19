-- Deployment-wide SMTP test cooldown, including environment-only configuration.
begin;
alter table public.council_payment_smtp_settings
  add column last_test_at timestamptz,
  alter column data drop not null,
  drop constraint council_payment_smtp_settings_version_check,
  add constraint council_payment_smtp_settings_version_check
    check ((version = 0 and data is null) or (version > 0 and data is not null));
-- A placeholder holds the cooldown before the first settings save. Reading its
-- null data still selects the environment fallback. Saves preserve last_test_at.
insert into public.council_payment_smtp_settings(id,version,data)
values(true,0,null) on conflict(id) do nothing;

create function public.council_payment_smtp_test_claim()
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.council_payment_smtp_settings set last_test_at = now()
    where id = true and (last_test_at is null or last_test_at < now() - interval '60 seconds');
  return found;
end;
$$;
revoke all on function public.council_payment_smtp_test_claim() from public,anon,authenticated;
grant execute on function public.council_payment_smtp_test_claim() to service_role;
commit;
