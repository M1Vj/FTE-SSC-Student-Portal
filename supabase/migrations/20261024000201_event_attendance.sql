-- Private student event attendance. Separate from council meeting attendance.
create table public.event_attendance_events (
  id uuid primary key,
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{32}$'),
  revision integer not null default 1 check (revision > 0),
  data jsonb not null check (data->>'status' in ('draft','open','closed'))
);
create table public.event_attendance_records (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.event_attendance_events(id),
  session_id uuid not null,
  student jsonb not null,
  student_id text generated always as (student->>'studentId') stored not null,
  checked_at timestamptz not null default clock_timestamp(),
  notice_evidence jsonb,
  source text not null check (source in ('self','kiosk','manual')),
  unique(event_id, session_id, student_id)
);
create table public.event_attendance_audit (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.event_attendance_events(id),
  occurred_at timestamptz not null default clock_timestamp(),
  actor text not null,
  action text not null,
  reason text,
  snapshot jsonb not null
);
alter table public.event_attendance_events enable row level security;
alter table public.event_attendance_records enable row level security;
alter table public.event_attendance_audit enable row level security;
revoke all on public.event_attendance_events, public.event_attendance_records, public.event_attendance_audit from public, anon, authenticated;
grant select, insert, update, delete on public.event_attendance_events, public.event_attendance_records, public.event_attendance_audit to service_role;

create function public.save_event_attendance(p_id uuid, p_revision integer, p_data jsonb, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; result public.event_attendance_events;
begin
  select * into e from public.event_attendance_events where id = p_id for update;
  if not found then raise exception 'Event was not found.'; end if;
  if e.revision is distinct from p_revision then raise exception 'Event changed. Reload before saving.'; end if;
  if e.data->'privacyNotice' is distinct from p_data->'privacyNotice' and e.data->'privacyNotice'->>'version' is not null and e.data->'privacyNotice'->>'version' is not distinct from p_data->'privacyNotice'->>'version' then raise exception 'Change the privacy notice version when its wording changes.'; end if;
  if exists (select 1 from public.event_attendance_records r where r.event_id = p_id and not exists (
    select 1 from jsonb_array_elements(p_data->'sessions') s where (s->>'id')::uuid = r.session_id
  )) then raise exception 'Sessions with attendance cannot be removed.'; end if;
  update public.event_attendance_events set data = p_data, revision = revision + 1 where id = p_id returning * into result;
  insert into public.event_attendance_audit(event_id,actor,action,snapshot) values(p_id,p_actor,'edit',jsonb_build_object('before',e.data - 'pinSecret','after',p_data - 'pinSecret'));
  return to_jsonb(result);
end $$;

create function public.record_event_attendance(p_event_id uuid, p_revision integer, p_session_id uuid, p_student jsonb, p_source text, p_actor text, p_reason text, p_remove_id uuid, p_notice jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; s jsonb; r public.event_attendance_records; duplicate boolean := false;
begin
  select * into e from public.event_attendance_events where id = p_event_id for share;
  if not found then raise exception 'Event was not found.'; end if;
  if p_remove_id is not null then
    if p_reason is null or length(trim(p_reason)) < 3 or p_actor is null then raise exception 'Correction reason required.'; end if;
    delete from public.event_attendance_records where id = p_remove_id and event_id = p_event_id returning * into r;
    if not found then raise exception 'Record was not found.'; end if;
    insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(p_event_id,p_actor,'remove',p_reason,to_jsonb(r));
    return jsonb_build_object('removed',p_remove_id);
  end if;
  if p_revision is null or e.revision <> p_revision then raise exception 'Event changed. Reload and try again.'; end if;
  if e.data->>'status' = 'draft' then raise exception 'Event was not found.'; end if;
  select value into s from jsonb_array_elements(e.data->'sessions') where (value->>'id')::uuid = p_session_id;
  if s is null then raise exception 'Event was not found.'; end if;
  if p_source <> 'manual' and (e.data->>'status' <> 'open' or clock_timestamp() < (s->>'opensAt')::timestamptz or clock_timestamp() >= (s->>'closesAt')::timestamptz)
    then raise exception 'Check-in is outside the session window or closed.'; end if;
  if p_source = 'manual' and (p_reason is null or length(trim(p_reason)) < 3 or p_actor is null) then raise exception 'Correction reason required.'; end if;
  if jsonb_array_length(e.data->'roster') > 0 and not exists(select 1 from jsonb_array_elements(e.data->'roster') v where v->>'studentId' = p_student->>'studentId')
    then raise exception 'Student ID is not on the event roster. Ask an officer for help.'; end if;
  if p_source='self' and (e.data->'privacyNotice' is null or p_notice->'notice' is distinct from e.data->'privacyNotice' or p_notice->>'action' is distinct from (case when e.data->'privacyNotice'->>'basis'='consent' then 'consent' else 'notice-delivered' end)) then raise exception 'Privacy notice changed. Reload and read it before submitting.'; end if;
  insert into public.event_attendance_records(event_id,session_id,student,source,notice_evidence) values(p_event_id,p_session_id,p_student,p_source,case when p_notice is null then null else p_notice || jsonb_build_object('recordedAt',clock_timestamp()) end)
    on conflict(event_id,session_id,student_id) do nothing returning * into r;
  if not found then
    duplicate := true;
    select * into r from public.event_attendance_records where event_id = p_event_id and session_id = p_session_id and student_id = p_student->>'studentId';
  elsif p_source = 'manual' then
    insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(p_event_id,p_actor,'add',p_reason,to_jsonb(r));
  end if;
  return jsonb_build_object('record',to_jsonb(r),'duplicate',duplicate);
end $$;
revoke all on function public.save_event_attendance(uuid,integer,jsonb,text) from public, anon, authenticated;
revoke all on function public.record_event_attendance(uuid,integer,uuid,jsonb,text,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_event_attendance(uuid,integer,jsonb,text) to service_role;
grant execute on function public.record_event_attendance(uuid,integer,uuid,jsonb,text,text,text,uuid,jsonb) to service_role;
