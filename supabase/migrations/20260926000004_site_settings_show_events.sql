-- Home hero: admins can hide the events showcase (events are optional content).
alter table public.site_settings
  add column if not exists show_events boolean not null default true;

comment on column public.site_settings.show_events is
  'When false, the public home hero hides the event showcase and the All events link.';
