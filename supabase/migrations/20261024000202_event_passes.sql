-- Event passes are private; only the validated server may use these RPCs.
create table public.event_attendance_registrations (
  id uuid primary key,
  event_id uuid not null references public.event_attendance_events(id),
  student jsonb not null,
  student_id text generated always as (student->>'studentId') stored not null,
  recovery_hash text not null check (recovery_hash ~ '^[a-f0-9]{64}$'),
  pass_hash text not null unique check (pass_hash ~ '^[a-f0-9]{64}$'),
  version integer not null default 1,
  notice_evidence jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique(event_id,student_id)
);
alter table public.event_attendance_records add column registration_id uuid references public.event_attendance_registrations(id);
alter table public.event_attendance_records add column actor text;
alter table public.event_attendance_records drop constraint event_attendance_records_source_check;
alter table public.event_attendance_records add check (source in ('self','kiosk','manual','scan','offline'));
alter table public.event_attendance_records add unique(session_id,registration_id);
create table public.event_attendance_attempts (
  attempt_id uuid primary key,
  event_id uuid not null references public.event_attendance_events(id),
  session_id uuid not null,
  registration_id uuid not null references public.event_attendance_registrations(id),
  actor text not null,
  record_id uuid not null,
  result jsonb not null,
  provisional_captured_at timestamptz,
  provisional_prepared_at timestamptz,
  received_at timestamptz not null default clock_timestamp()
);
alter table public.event_attendance_registrations enable row level security;
alter table public.event_attendance_attempts enable row level security;
revoke all on public.event_attendance_registrations, public.event_attendance_attempts from public, anon, authenticated;
grant select,insert,update,delete on public.event_attendance_registrations, public.event_attendance_attempts to service_role;

-- Atomic cross-replica budget on event/student, deliberately independent of campus NAT.
create table public.event_attendance_registration_limits (
  event_id uuid not null references public.event_attendance_events(id),
  student_id text not null,
  window_at timestamptz not null,
  attempts integer not null,
  primary key(event_id,student_id,window_at)
);
create index on public.event_attendance_registration_limits(window_at);
alter table public.event_attendance_registration_limits enable row level security;
revoke all on public.event_attendance_registration_limits from public,anon,authenticated;
grant select,insert,update,delete on public.event_attendance_registration_limits to service_role;

create function public.public_event_attendance(p_code text)
returns jsonb language sql security invoker set search_path = '' as $$
  select (data-'roster'-'pinSecret') || jsonb_build_object('id',id,'code',code,'revision',revision,
    'fields',case when jsonb_array_length(data->'roster')>0 and not (data->'fields' ? 'name') then (data->'fields')||'"name"'::jsonb else data->'fields' end)
  from public.event_attendance_events where code=p_code and data->>'status'<>'draft';
$$;
revoke all on function public.public_event_attendance(text) from public,anon,authenticated;
grant execute on function public.public_event_attendance(text) to service_role;

create function public.register_event_pass(p_code text,p_revision integer,p_registration jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; r public.event_attendance_registrations; canonical jsonb; n integer;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  if not found or e.data->>'status'='draft' then return jsonb_build_object('error','Event was not found.'); end if;
  if e.revision is distinct from p_revision then return jsonb_build_object('error','Event changed. Reload and try again.'); end if;
  if e.data->'privacyNotice' is null or p_registration->'noticeEvidence'->'notice' is distinct from e.data->'privacyNotice' or p_registration->'noticeEvidence'->>'action' is distinct from (case when e.data->'privacyNotice'->>'basis'='consent' then 'consent' else 'notice-delivered' end) then return jsonb_build_object('error','Privacy notice changed. Reload and read it before submitting.'); end if;
  delete from public.event_attendance_registration_limits where (event_id,student_id,window_at) in
    (select event_id,student_id,window_at from public.event_attendance_registration_limits where window_at<clock_timestamp()-interval '2 minutes' order by window_at limit 100);
  insert into public.event_attendance_registration_limits(event_id,student_id,window_at,attempts)
    values(e.id,p_registration->'student'->>'studentId',date_trunc('minute',clock_timestamp()),1)
    on conflict(event_id,student_id,window_at) do update set attempts=public.event_attendance_registration_limits.attempts+1 returning attempts into n;
  if n>12 then return jsonb_build_object('error','Too many attempts. Wait a minute and try again.'); end if;
  canonical:=p_registration->'student';
  if jsonb_array_length(e.data->'roster')>0 then
    select value into canonical from jsonb_array_elements(e.data->'roster') where value->>'studentId'=p_registration->'student'->>'studentId';
    if canonical is null then return jsonb_build_object('error','Registration could not be completed. Check your student ID and full name against your school or event records. If they are correct, bring your physical school ID to the attendance desk.'); end if;
    if nullif(trim(canonical->>'name'),'') is null or
      lower(regexp_replace(trim(normalize(coalesce(canonical->>'name',''),NFKC)),'[[:space:]]+',' ','g')) <>
      lower(regexp_replace(trim(normalize(coalesce(p_registration->'student'->>'name',''),NFKC)),'[[:space:]]+',' ','g'))
    then return jsonb_build_object('error','Registration could not be completed. Check your student ID and full name against your school or event records. If they are correct, bring your physical school ID to the attendance desk.'); end if;
    canonical:=(p_registration->'student')||canonical;
  end if;
  select * into r from public.event_attendance_registrations where event_id=e.id and student_id=p_registration->'student'->>'studentId';
  if r.id is null then
    if e.data->>'status'<>'open' or clock_timestamp()>=coalesce(e.data->>'registrationClosesAt',e.data->'sessions'->0->>'closesAt')::timestamptz then return jsonb_build_object('error','Registration is closed.'); end if;
    if clock_timestamp()<coalesce(e.data->>'registrationOpensAt',e.data->'sessions'->0->>'opensAt')::timestamptz then return jsonb_build_object('error','Registration is not yet open. Check the registration dates shown above, or ask an officer at the attendance desk.'); end if;
    insert into public.event_attendance_registrations(id,event_id,student,recovery_hash,pass_hash,notice_evidence)
      values((p_registration->>'id')::uuid,e.id,canonical,p_registration->>'recoveryHash',p_registration->>'passHash',(p_registration->'noticeEvidence') || jsonb_build_object('recordedAt',clock_timestamp()))
      on conflict(event_id,student_id) do nothing returning * into r;
    if r.id is null then select * into r from public.event_attendance_registrations where event_id=e.id and student_id=p_registration->'student'->>'studentId'; end if;
  end if;
  if r.recovery_hash<>p_registration->>'recoveryHash' then return jsonb_build_object('error','Already registered; ask an officer at the desk.'); end if;
  return jsonb_build_object('id',r.id,'eventId',r.event_id,'student',r.student,'recoveryHash',r.recovery_hash,'passHash',r.pass_hash,'version',r.version,'createdAt',r.created_at);
end $$;

create function public.reissue_event_pass(p_event_id uuid,p_id uuid,p_version integer,p_hash text,p_actor text,p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare r public.event_attendance_registrations;
begin
  if coalesce(length(trim(p_reason)),0)<3 or nullif(p_actor,'') is null then return jsonb_build_object('error','Give a reissue reason.'); end if;
  perform 1 from public.event_attendance_events where id=p_event_id for share;
  update public.event_attendance_registrations set version=version+1,pass_hash=p_hash,recovery_hash=p_hash
    where id=p_id and event_id=p_event_id and version=p_version returning * into r;
  if not found then return jsonb_build_object('error','Pass changed. Reload before reissuing.'); end if;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot)
    values(p_event_id,p_actor,'reissue',p_reason,jsonb_build_object('registrationId',p_id,'version',r.version));
  return jsonb_build_object('ok',true);
end $$;

create function public.scan_event_pass(p_code text,p_session_id uuid,p_attempt_id uuid,p_actor text,p_hash text,p_registration_id uuid,p_offline jsonb)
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
    return a.result;
  end if;
  select value into s from jsonb_array_elements(e.data->'sessions') where (value->>'id')::uuid=p_session_id;
  captured:=case when p_offline is null then clock_timestamp() else (p_offline->>'capturedAt')::timestamptz end;
  if p_offline is not null and (e.data->>'status'<>'open' or clock_timestamp()<(s->>'opensAt')::timestamptz or clock_timestamp()>=(s->>'closesAt')::timestamptz) then return jsonb_build_object('error','Offline capture time needs review: session is now closed.'); end if;
  if s is null or e.data->>'status'<>'open' or captured<(s->>'opensAt')::timestamptz or captured>=(s->>'closesAt')::timestamptz then return jsonb_build_object('error','Check-in is outside the session window or closed.'); end if;
  if p_offline is not null and (captured>clock_timestamp()+interval '30 seconds' or captured<(p_offline->>'preparedAt')::timestamptz-interval '30 seconds') then return jsonb_build_object('error','Offline capture time needs review.'); end if;
  insert into public.event_attendance_records(event_id,session_id,student,source,registration_id,actor)
    values(e.id,p_session_id,r.student,case when p_offline is null then 'scan' else 'offline' end,r.id,p_actor)
    on conflict(event_id,session_id,student_id) do nothing returning * into rec;
  if rec.id is null then
    duplicate:=true;
    select * into rec from public.event_attendance_records where event_id=e.id and session_id=p_session_id and student_id=r.student_id;
  end if;
  result:=jsonb_build_object('duplicate',duplicate,'record',jsonb_build_object('id',rec.id,'eventId',rec.event_id,'sessionId',rec.session_id,'student',rec.student,'checkedAt',rec.checked_at,'source',rec.source,'registrationId',rec.registration_id,'actor',rec.actor));
  insert into public.event_attendance_attempts(attempt_id,event_id,session_id,registration_id,actor,record_id,result) values(p_attempt_id,e.id,p_session_id,r.id,p_actor,rec.id,result);
  return result;
end $$;

create function public.undo_event_pass_scan(p_code text,p_record_id uuid,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; rec public.event_attendance_records;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  delete from public.event_attendance_records where id=p_record_id and event_id=e.id and actor=p_actor and source='scan' and checked_at>=clock_timestamp()-interval '10 seconds' returning * into rec;
  if not found then return jsonb_build_object('error','Undo window has expired. Use a reasoned manual correction.'); end if;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,p_actor,'remove','Officer undo within 10 seconds',to_jsonb(rec));
  return jsonb_build_object('ok',true);
end $$;

create function public.count_event_attendance(p_code text)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object('counts',coalesce(jsonb_object_agg(session_id,n),'{}'::jsonb)) from
    (select r.session_id,count(*) as n from public.event_attendance_records r join public.event_attendance_events e on e.id=r.event_id where e.code=p_code group by r.session_id) c;
$$;
revoke all on function public.register_event_pass(text,integer,jsonb), public.reissue_event_pass(uuid,uuid,integer,text,text,text), public.scan_event_pass(text,uuid,uuid,text,text,uuid,jsonb), public.undo_event_pass_scan(text,uuid,text), public.count_event_attendance(text) from public,anon,authenticated;
grant execute on function public.register_event_pass(text,integer,jsonb), public.reissue_event_pass(uuid,uuid,integer,text,text,text), public.scan_event_pass(text,uuid,uuid,text,text,uuid,jsonb), public.undo_event_pass_scan(text,uuid,text), public.count_event_attendance(text) to service_role;
