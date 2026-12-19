-- Help-desk walk-ins: a lower-assurance source recorded by an officer after a physical
-- school ID check. The session window and roster still apply; a reason is audited.
alter table public.event_attendance_records drop constraint event_attendance_records_source_check;
alter table public.event_attendance_records add check (source in ('self','kiosk','manual','scan','typed','offline','walkin'));

create or replace function public.record_event_attendance(p_event_id uuid, p_revision integer, p_session_id uuid, p_student jsonb, p_source text, p_actor text, p_reason text, p_remove_id uuid, p_notice jsonb default null)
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
  if p_source in ('manual','walkin') and (p_reason is null or length(trim(p_reason)) < 3 or p_actor is null) then raise exception 'Correction reason required.'; end if;
  if jsonb_array_length(e.data->'roster') > 0 and not exists(select 1 from jsonb_array_elements(e.data->'roster') v where v->>'studentId' = p_student->>'studentId')
    then raise exception 'Student ID is not on the event roster. Ask an officer for help.'; end if;
  if p_source='self' and (e.data->'privacyNotice' is null or p_notice->'notice' is distinct from e.data->'privacyNotice' or p_notice->>'action' is distinct from case when e.data->'privacyNotice'->>'basis'='consent' then 'consent' else 'notice-delivered' end) then raise exception 'Privacy notice changed. Reload and read it before submitting.'; end if;
  insert into public.event_attendance_records(event_id,session_id,student,source,notice_evidence,actor) values(p_event_id,p_session_id,p_student,p_source,case when p_notice is null then null else p_notice || jsonb_build_object('recordedAt',clock_timestamp()) end,case when p_source='walkin' then p_actor else null end)
    on conflict(event_id,session_id,student_id) do nothing returning * into r;
  if not found then
    duplicate := true;
    select * into r from public.event_attendance_records where event_id = p_event_id and session_id = p_session_id and student_id = p_student->>'studentId';
  elsif p_source in ('manual','walkin') then
    insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(p_event_id,p_actor,'add',p_reason,to_jsonb(r));
  end if;
  return jsonb_build_object('record',to_jsonb(r),'duplicate',duplicate);
end $$;
revoke all on function public.record_event_attendance(uuid,integer,uuid,jsonb,text,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.record_event_attendance(uuid,integer,uuid,jsonb,text,text,text,uuid,jsonb) to service_role;
