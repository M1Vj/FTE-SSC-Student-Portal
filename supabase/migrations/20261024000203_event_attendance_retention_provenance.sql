-- Typed provenance and conservative cross-device absentee reconciliation.
alter table public.event_attendance_records drop constraint event_attendance_records_source_check;
alter table public.event_attendance_records add check (source in ('self','kiosk','manual','scan','typed','offline'));
create table public.event_attendance_prepared_devices (
  event_id uuid not null references public.event_attendance_events(id),
  actor text not null,
  device_id text not null,
  prepared_at timestamptz not null default clock_timestamp(),
  primary key(event_id,actor,device_id)
);
alter table public.event_attendance_prepared_devices enable row level security;
revoke all on public.event_attendance_prepared_devices from public,anon,authenticated;
grant select,insert,update,delete on public.event_attendance_prepared_devices to service_role;
create function public.prepare_event_attendance_device(p_event_id uuid,p_actor text,p_device_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  -- Serialize admission with event saves before registering the device.
  perform 1 from public.event_attendance_events where id=p_event_id for share;
  if not found then raise exception 'Event was not found.'; end if;
  insert into public.event_attendance_prepared_devices(event_id,actor,device_id)
     values(p_event_id,p_actor,p_device_id) on conflict(event_id,actor,device_id) do update set prepared_at=clock_timestamp();
  return '{}'::jsonb;
end;
$$;
revoke all on function public.prepare_event_attendance_device(uuid,text,text) from public,anon,authenticated;
grant execute on function public.prepare_event_attendance_device(uuid,text,text) to service_role;

create function public.release_event_attendance_device(p_event_id uuid,p_device_actor text,p_device_id text,p_actor text,p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare device public.event_attendance_prepared_devices;
begin
  if nullif(p_actor,'') is null or length(trim(coalesce(p_reason,'')))<3 then
    return jsonb_build_object('error','Give a device retirement reason of at least 3 characters.');
  end if;
  perform 1 from public.event_attendance_events where id=p_event_id for update;
  if not found then return jsonb_build_object('error','Event was not found.'); end if;
  delete from public.event_attendance_prepared_devices where event_id=p_event_id and actor=p_device_actor and device_id=p_device_id returning * into device;
  if not found then return jsonb_build_object('error','Prepared device was not found. Reload the device list.'); end if;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot)
    values(p_event_id,p_actor,'device-release',p_reason,to_jsonb(device));
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.release_event_attendance_device(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.release_event_attendance_device(uuid,text,text,text,text) to service_role;

create function public.guard_prepared_event_sessions()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(old.data->'sessions') previous
    where not exists (select 1 from jsonb_array_elements(new.data->'sessions') current_session
      where current_session->>'id'=previous->>'id'))
    and exists (select 1 from public.event_attendance_prepared_devices where event_id=new.id)
  then raise exception 'Reconcile and clear every prepared device before removing sessions.'; end if;
  return new;
end $$;
revoke all on function public.guard_prepared_event_sessions() from public,anon,authenticated;
grant execute on function public.guard_prepared_event_sessions() to service_role;
create trigger event_prepared_session_guard before update of data on public.event_attendance_events
for each row execute function public.guard_prepared_event_sessions();

create or replace function public.scan_event_pass(p_code text,p_session_id uuid,p_attempt_id uuid,p_actor text,p_hash text,p_registration_id uuid,p_offline jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; r public.event_attendance_registrations; a public.event_attendance_attempts; rec public.event_attendance_records; s jsonb; captured timestamptz; duplicate boolean:=false; result jsonb;
begin
  if nullif(p_actor,'') is null then return jsonb_build_object('error','Administrator access is required.'); end if;
  -- Compatible shared locks allow concurrent officers while excluding event edits.
  select * into e from public.event_attendance_events where code=p_code for share;
  if not found or e.data->>'status'='draft' then return jsonb_build_object('error','Event was not found.'); end if;
  select * into r from public.event_attendance_registrations where event_id=e.id and
    ((p_hash is not null and pass_hash=p_hash) or (p_hash is null and id=p_registration_id)) for share;
  if not found or (p_offline is not null and r.id<>(p_offline->>'registrationId')::uuid) then return jsonb_build_object('error','Not registered / revoked / wrong event.'); end if;
  -- Only the same attempt serializes; independent students never contend here.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt_id::text,0));
  select * into a from public.event_attendance_attempts where attempt_id=p_attempt_id;
  if found then
    if a.actor<>p_actor or a.event_id<>e.id or a.session_id<>p_session_id or a.registration_id<>r.id then return jsonb_build_object('error','Attempt identifier was already used.'); end if;
    if not exists(select 1 from public.event_attendance_records where id=a.record_id) then return jsonb_build_object('error','Scan was undone. Rescan with a new attempt.'); end if;
    if p_offline is not null then update public.event_attendance_attempts set provisional_captured_at=coalesce(provisional_captured_at,(p_offline->>'capturedAt')::timestamptz),provisional_prepared_at=coalesce(provisional_prepared_at,(p_offline->>'preparedAt')::timestamptz) where attempt_id=p_attempt_id; end if;
    return a.result;
  end if;
  select value into s from jsonb_array_elements(e.data->'sessions') where (value->>'id')::uuid=p_session_id;
  captured:=case when p_offline is null then clock_timestamp() else (p_offline->>'capturedAt')::timestamptz end;
  if p_offline is not null and (e.data->>'status'<>'open' or clock_timestamp()<(s->>'opensAt')::timestamptz or clock_timestamp()>=(s->>'closesAt')::timestamptz) then return jsonb_build_object('error','Offline capture time needs review: session is now closed.'); end if;
  if s is null or e.data->>'status'<>'open' or captured<(s->>'opensAt')::timestamptz or captured>=(s->>'closesAt')::timestamptz then return jsonb_build_object('error','Check-in is outside the session window or closed.'); end if;
  if p_offline is not null and (captured>clock_timestamp()+interval '30 seconds' or captured<(p_offline->>'preparedAt')::timestamptz-interval '30 seconds') then return jsonb_build_object('error','Offline capture time needs review.'); end if;
  insert into public.event_attendance_records(event_id,session_id,student,source,registration_id,actor)
    values(e.id,p_session_id,r.student,case when p_offline is not null then case when p_offline->>'source'='typed' then 'typed' else 'scan' end when p_hash is null then 'typed' else 'scan' end,r.id,p_actor)
    on conflict(event_id,session_id,student_id) do nothing returning * into rec;
  if rec.id is null then
    duplicate:=true;
    select * into rec from public.event_attendance_records where event_id=e.id and session_id=p_session_id and student_id=r.student_id;
  end if;
  result:=jsonb_build_object('duplicate',duplicate,'record',jsonb_build_object('id',rec.id,'eventId',rec.event_id,'sessionId',rec.session_id,'student',rec.student,'checkedAt',rec.checked_at,'source',rec.source,'registrationId',rec.registration_id,'actor',rec.actor));
  insert into public.event_attendance_attempts(attempt_id,event_id,session_id,registration_id,actor,record_id,result,provisional_captured_at,provisional_prepared_at) values(p_attempt_id,e.id,p_session_id,r.id,p_actor,rec.id,result,(p_offline->>'capturedAt')::timestamptz,(p_offline->>'preparedAt')::timestamptz);
  return result;
end $$;

create or replace function public.undo_event_pass_scan(p_code text,p_record_id uuid,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; rec public.event_attendance_records;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  delete from public.event_attendance_records where id=p_record_id and event_id=e.id and actor=p_actor and source in ('scan','typed') and checked_at>=clock_timestamp()-interval '10 seconds' returning * into rec;
  if not found then return jsonb_build_object('error','Undo window has expired. Use a reasoned manual correction.'); end if;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,p_actor,'remove','Officer undo within 10 seconds',to_jsonb(rec));
  return jsonb_build_object('ok',true);
end $$;

