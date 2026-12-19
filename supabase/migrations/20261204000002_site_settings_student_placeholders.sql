-- Additive schema support for admin-configured student detail input placeholders.
-- Existing records are unaffected; default '{}' leaves placeholders unset until configured.
begin;

alter table public.site_settings
  add column if not exists student_detail_placeholders jsonb not null default '{}'::jsonb;

create or replace function public.valid_student_detail_placeholders(placeholders jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v jsonb;
  val text;
begin
  if jsonb_typeof(placeholders) is distinct from 'object' then
    return false;
  end if;
  for k, v in select key, value from jsonb_each(placeholders) loop
    if k not in ('studentId', 'name', 'program', 'year', 'email', 'mobile') then
      return false;
    end if;
    if jsonb_typeof(v) is distinct from 'string' then
      return false;
    end if;
    val := v #>> '{}';
    if length(val) > 80
      or val ~ '[<>[:cntrl:]]'
      or val ~* 'javascript:' then
      return false;
    end if;
  end loop;
  return true;
end $$;

grant execute on function public.valid_student_detail_placeholders(jsonb)
  to anon, authenticated, service_role;
revoke execute on function public.valid_student_detail_placeholders(jsonb) from public;

alter table public.site_settings
  drop constraint if exists site_settings_student_detail_placeholders_valid;

alter table public.site_settings
  add constraint site_settings_student_detail_placeholders_valid
  check (public.valid_student_detail_placeholders(student_detail_placeholders));

comment on column public.site_settings.student_detail_placeholders is
  'Admin-configured placeholder text and matching validation examples for student detail fields (studentId, name, program, year, email, mobile).';

commit;
