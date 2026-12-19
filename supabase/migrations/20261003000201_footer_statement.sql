-- SET/P11: local rehearsal only. The existing audit trigger records every
-- column in the same transaction as the conditional site-settings update.
alter table public.site_settings
  add column if not exists footer_statement_line1 text not null default 'Transparency creates',
  add column if not exists footer_statement_line2 text not null default 'trust.',
  add column if not exists footer_statement_line3 text not null default 'Accountability builds',
  add column if not exists footer_statement_line4 text not null default 'leadership.';

-- Reapplying is safe: the check constraint is added only when missing.
do $$
begin
  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'site_settings'
      and c.conname = 'site_settings_footer_statement_valid'
  ) then
    alter table public.site_settings add constraint site_settings_footer_statement_valid check (
      length(btrim(footer_statement_line1)) between 1 and 280 and
      length(btrim(footer_statement_line2)) between 1 and 280 and
      length(btrim(footer_statement_line3)) between 1 and 280 and
      length(btrim(footer_statement_line4)) between 1 and 280
    );
  end if;
end
$$;

create or replace function public.site_settings_touch_version()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
drop trigger if exists site_settings_touch_version on public.site_settings;
create trigger site_settings_touch_version before update on public.site_settings
for each row execute function public.site_settings_touch_version();
revoke all on function public.site_settings_touch_version() from public, anon, authenticated;
