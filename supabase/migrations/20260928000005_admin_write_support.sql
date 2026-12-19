-- DAL-2 adds administrative write states and supporting metadata.
-- RLS and service-role grants are already managed by the earlier migrations.

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join unnest(c.conkey) as key_column(attnum) on true
    join pg_attribute a on a.attrelid = t.oid and a.attnum = key_column.attnum
    where n.nspname = 'public'
      and t.relname = 'expenses'
      and c.contype = 'c'
      and a.attname = 'status'
      and array_length(c.conkey, 1) = 1
      and pg_get_constraintdef(c.oid) like '%Approved%'
      and pg_get_constraintdef(c.oid) like '%Published%'
    order by c.conname
  loop
    execute format('alter table public.expenses drop constraint %I', constraint_name);
  end loop;

  alter table public.expenses
    add constraint expenses_status_check
    check (status in ('Approved', 'Published', 'Voided'));
end;
$$;

alter table public.expenses
  add column if not exists void_reason text;

alter table public.expenses
  add column if not exists voided_at timestamptz;

alter table public.officers
  add column if not exists active boolean not null default true;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join unnest(c.conkey) as key_column(attnum) on true
    join pg_attribute a on a.attrelid = t.oid and a.attnum = key_column.attnum
    where n.nspname = 'public'
      and t.relname = 'official_records'
      and c.contype = 'c'
      and a.attname = 'status'
      and array_length(c.conkey, 1) = 1
      and pg_get_constraintdef(c.oid) like '%Published%'
      and pg_get_constraintdef(c.oid) like '%Archived%'
      and pg_get_constraintdef(c.oid) like '%Draft%'
    order by c.conname
  loop
    execute format('alter table public.official_records drop constraint %I', constraint_name);
  end loop;

  alter table public.official_records
    add constraint official_records_status_check
    check (status in ('Published', 'Archived', 'Draft', 'Needs review'));
end;
$$;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join unnest(c.conkey) as key_column(attnum) on true
    join pg_attribute a on a.attrelid = t.oid and a.attnum = key_column.attnum
    where n.nspname = 'public'
      and t.relname = 'meeting_attendance'
      and c.contype = 'c'
      and a.attname = 'status'
      and array_length(c.conkey, 1) = 1
      and pg_get_constraintdef(c.oid) like '%Present%'
      and pg_get_constraintdef(c.oid) like '%Absent%'
      and pg_get_constraintdef(c.oid) like '%Late%'
      and pg_get_constraintdef(c.oid) like '%Excused%'
    order by c.conname
  loop
    execute format('alter table public.meeting_attendance drop constraint %I', constraint_name);
  end loop;

  alter table public.meeting_attendance
    add constraint meeting_attendance_status_check
    check (status in ('Present', 'Absent', 'Late', 'Excused', 'Unexcused'));
end;
$$;

alter table public.messages
  add column if not exists internal_notes jsonb default '[]'::jsonb;

create or replace function public.admin_update_project(p_project_id text, p_term_id text, p_patch jsonb)
returns setof public.projects
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Project patch must be a JSON object.' using errcode = '22023';
  end if;
  if p_patch ? 'details' and jsonb_typeof(p_patch -> 'details') <> 'object' then
    raise exception 'Project details patch must be a JSON object.' using errcode = '22023';
  end if;

  return query
    update public.projects as project
    set name = case when p_patch ? 'name' then p_patch ->> 'name' else project.name end,
        slug = case when p_patch ? 'slug' then p_patch ->> 'slug' else project.slug end,
        status = case when p_patch ? 'status' then p_patch ->> 'status' else project.status end,
        summary = case when p_patch ? 'summary' then p_patch ->> 'summary' else project.summary end,
        published = case when p_patch ? 'published' then (p_patch ->> 'published')::boolean else project.published end,
        details = coalesce(project.details, '{}'::jsonb) || coalesce(p_patch -> 'details', '{}'::jsonb)
    where project.id = p_project_id
      and project.term_id = p_term_id
    returning project.*;
end;
$$;

revoke all on function public.admin_update_project(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_update_project(text, text, jsonb)
  to service_role;

create or replace function public.admin_set_meeting_attendance(p_meeting_id text, p_officer_id text, p_term_id text, p_status text)
returns setof public.meeting_attendance
language plpgsql
security invoker
set search_path = ''
as $$
declare
  officer_active boolean;
begin
  if p_status not in ('Present', 'Late', 'Excused', 'Unexcused') then
    raise exception 'Attendance status is invalid.' using errcode = '22023';
  end if;

  select officer.active into officer_active
  from public.officers as officer
  where officer.id = p_officer_id and officer.term_id = p_term_id
  for update;
  if not found then
    return;
  end if;
  if officer_active is not true then
    raise exception 'Inactive officers cannot be added to meeting attendance.' using errcode = '55000';
  end if;
  if not exists (
    select 1 from public.meetings as meeting
    where meeting.id = p_meeting_id and meeting.term_id = p_term_id
  ) then
    return;
  end if;

  return query
    insert into public.meeting_attendance (meeting_id, term_id, officer_id, status)
    values (p_meeting_id, p_term_id, p_officer_id, p_status)
    on conflict (meeting_id, officer_id)
    do update set status = excluded.status
    returning *;
end;
$$;

revoke all on function public.admin_set_meeting_attendance(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_meeting_attendance(text, text, text, text)
  to service_role;

create or replace function public.admin_add_message_note(p_message_id text, p_note text)
returns setof public.messages
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_notes jsonb;
  updated_count integer;
begin
  if p_message_id is null or btrim(p_message_id) = '' then
    raise exception 'Message ID is required.' using errcode = '22023';
  end if;
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1000 then
    raise exception 'Message note must contain 1 to 1000 characters.' using errcode = '22023';
  end if;

  select coalesce(message.internal_notes, '[]'::jsonb)
    into current_notes
  from public.messages as message
  where message.id = btrim(p_message_id)
    and message.council_id = 'fte-ssc'
  for update;

  if not found then
    return;
  end if;
  if jsonb_typeof(current_notes) <> 'array' or exists (
    select 1
    from jsonb_array_elements(current_notes) as note(value)
    where jsonb_typeof(note.value) <> 'string'
  ) then
    raise exception 'Message internal notes must be a JSON array of strings.' using errcode = '22023';
  end if;

  return query
    update public.messages as message
    set internal_notes = current_notes || jsonb_build_array(btrim(p_note))
    where message.id = btrim(p_message_id)
      and message.council_id = 'fte-ssc'
    returning message.*;

  get diagnostics updated_count = row_count;
  if updated_count = 0 and exists (
    select 1 from public.messages as message
    where message.id = btrim(p_message_id) and message.council_id = 'fte-ssc'
  ) then
    raise exception 'Message note could not be appended.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.admin_add_message_note(text, text)
  from public, anon, authenticated;
grant execute on function public.admin_add_message_note(text, text)
  to service_role;
