-- Public entry points retain private attendance storage and registration data.
begin;
alter table public.site_settings
  add column show_payments boolean not null default true,
  add column show_attendance boolean not null default true;
alter table public.site_settings alter column sections set default
  '["hero","services","projects","funds","documents","officers","announcements"]'::jsonb;
update public.site_settings set sections = '["hero","services"]'::jsonb || coalesce((
  select jsonb_agg(value order by position)
  from jsonb_array_elements(sections) with ordinality as entries(value, position)
  where value not in ('"hero"'::jsonb, '"services"'::jsonb)
), '[]'::jsonb) where not sections ? 'services';

-- The existing public.events primary key is text (not UUID).
alter table public.event_attendance_events add column public_event_id text
  references public.events(id) on delete set null;
create index event_attendance_public_event_id on public.event_attendance_events(public_event_id)
  where public_event_id is not null;

-- Keep the existing atomic save RPC. Extract its association into the FK;
-- column-only FK deletion updates must not restore a stale JSON association.
create function public.set_attendance_public_event() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.data ? 'publicEventId' then
    new.public_event_id := nullif(new.data->>'publicEventId', '');
  end if;
  new.data := new.data - 'publicEventId';
  return new;
end $$;
create trigger event_attendance_public_event before insert or update of data
  on public.event_attendance_events for each row execute function public.set_attendance_public_event();
revoke all on function public.set_attendance_public_event() from public, anon, authenticated;
grant execute on function public.set_attendance_public_event() to service_role;
commit;
