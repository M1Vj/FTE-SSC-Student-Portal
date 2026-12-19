begin;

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
  if p_source='self' and (p_notice->'notice' is distinct from coalesce(nullif(e.data->'privacyNotice', 'null'::jsonb), '{}'::jsonb) or p_notice->>'action' is distinct from case when e.data->'privacyNotice'->>'basis'='consent' then 'consent' else 'notice-delivered' end) then raise exception 'Privacy notice changed. Reload and read it before submitting.'; end if;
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

create or replace function public.register_event_pass(p_code text,p_revision integer,p_registration jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events; r public.event_attendance_registrations; canonical jsonb; n integer;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  if not found or e.data->>'status'='draft' then return jsonb_build_object('error','Event was not found.'); end if;
  if e.revision is distinct from p_revision then return jsonb_build_object('error','Event changed. Reload and try again.'); end if;
  if p_registration->'noticeEvidence'->'notice' is distinct from coalesce(nullif(e.data->'privacyNotice', 'null'::jsonb), '{}'::jsonb) or p_registration->'noticeEvidence'->>'action' is distinct from (case when e.data->'privacyNotice'->>'basis'='consent' then 'consent' else 'notice-delivered' end) then return jsonb_build_object('error','Privacy notice changed. Reload and read it before submitting.'); end if;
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

create or replace function public.mutate_event_excuse(p_code text,p_action text,p_payload jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  e public.event_attendance_events;
  x public.event_attendance_excuses;
  d jsonb; canonical jsonb; submitted jsonb; receipt jsonb; chosen jsonb;
  sid text; student text; reason text; deadline timestamptz; last_end timestamptz;
  appealed boolean; same_officer boolean; approved boolean; decision jsonb; decisions jsonb;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  if not found or (p_actor is null and e.data->>'status'='draft') then return jsonb_build_object('error','Event was not found.'); end if;
  if p_action='submit' then
    if e.data->>'status'='draft' then return jsonb_build_object('error','Event was not found.'); end if;
    select max((s->>'closesAt')::timestamptz) into last_end from jsonb_array_elements(e.data->'sessions') s;
    deadline:=coalesce((e.data->>'excuseDeadline')::timestamptz,last_end+interval '7 days');
    if clock_timestamp()>deadline then return jsonb_build_object('error','The excuse submission deadline has passed. Ask an officer at the desk.'); end if;
    if (p_payload->'noticeEvidence'->>'noticeVersion') is distinct from (e.data->'privacyNotice'->>'version') or
      (p_payload->'noticeEvidence'->'notice') is distinct from coalesce(nullif(e.data->'privacyNotice', 'null'::jsonb), '{}'::jsonb) or
      (p_payload->'noticeEvidence'->>'attachmentRetentionDays')::integer is distinct from coalesce((e.data->>'attachmentRetentionDays')::integer,30)
    then return jsonb_build_object('error','The excuse notice changed. Reload before submitting.'); end if;
    submitted:=p_payload->'student'; student:=submitted->>'studentId';
    if student is null or student!~'^[A-Z0-9][A-Z0-9._/-]{0,63}$' or nullif(trim(submitted->>'name'),'') is null then return jsonb_build_object('error','Excuse could not be completed. Ask an officer at the desk.'); end if;
    canonical:=submitted;
    if jsonb_array_length(e.data->'roster')>0 then
      select s into canonical from jsonb_array_elements(e.data->'roster') s where s->>'studentId'=student;
      if canonical is null or nullif(trim(canonical->>'name'),'') is null or
        lower(regexp_replace(trim(normalize(canonical->>'name',NFKC)),'\s+',' ','g')) <> lower(regexp_replace(trim(normalize(submitted->>'name',NFKC)),'\s+',' ','g'))
      then return jsonb_build_object('error','Excuse could not be completed. Ask an officer at the desk.'); end if;
    end if;
    chosen:=p_payload->'sessionIds';
    if jsonb_typeof(chosen)<>'array' or jsonb_array_length(chosen)<1 or jsonb_array_length(chosen)>16 or
      (select count(distinct value) from jsonb_array_elements_text(chosen))<>jsonb_array_length(chosen)
    then return jsonb_build_object('error','Choose valid event sessions.'); end if;
    for sid in select jsonb_array_elements_text(chosen) loop
      if not exists(select 1 from jsonb_array_elements(e.data->'sessions') s where s->>'id'=sid) then return jsonb_build_object('error','Choose valid event sessions.'); end if;
    end loop;
    reason:=trim(p_payload->>'reason');
    if reason is null or length(reason)<1 or length(reason)>4000 then return jsonb_build_object('error','Excuse reason is required.'); end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(e.id::text||':excuse:'||student,0));
    if exists(select 1 from public.event_attendance_excuses q where q.event_id=e.id and q.student_id=student and exists(select 1 from jsonb_array_elements_text(q.data->'sessionIds') old_sid where chosen ? old_sid))
      then return jsonb_build_object('error','An excuse already covers a selected session. Use its reference or ask an officer.'); end if;
    d:=jsonb_build_object('id',p_payload->>'id','eventId',e.id,'reference',p_payload->>'reference','student',canonical,'sessionIds',chosen,'reason',reason,'status','Submitted','createdAt',clock_timestamp(),'revision',1,'noticeEvidence',p_payload->'noticeEvidence');
    if p_payload ? 'attachment' then
      if p_payload->'attachment'->>'key' <> e.id::text||'/'||(p_payload->>'id') or
        p_payload->'attachment'->>'contentType' not in ('application/pdf','image/png','image/jpeg') or
        (p_payload->'attachment'->>'size')::integer not between 1 and 3145728 then return jsonb_build_object('error','Invalid attachment.'); end if;
      d:=d||jsonb_build_object('attachment',p_payload->'attachment');
    end if;
    insert into public.event_attendance_excuses(id,event_id,reference,student_id,data) values((d->>'id')::uuid,e.id,d->>'reference',student,d);
    return d;
  end if;
  if p_action in ('status','appeal') then
    select * into x from public.event_attendance_excuses where event_id=e.id and reference=p_payload->>'reference' and student_id=p_payload->>'studentId' for update;
    if not found then return jsonb_build_object('error','Excuse was not found. Check the reference and student ID or ask an officer.'); end if;
    d:=x.data;
    if p_action='appeal' then
      if d->>'status'<>'Rejected' or d ? 'appeal' then return jsonb_build_object('error','Only one appeal of a rejected excuse is allowed.'); end if;
      reason:=trim(p_payload->>'statement');
      if reason is null or length(reason)<1 or length(reason)>4000 then return jsonb_build_object('error','Appeal statement is required.'); end if;
      d:=d||jsonb_build_object('status','Appealed','appeal',jsonb_build_object('statement',reason,'at',clock_timestamp()),'revision',(d->>'revision')::integer+1);
      update public.event_attendance_excuses set data=d where id=x.id;
      insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,'student-reference','excuse-appeal',reason,d);
    end if;
    -- Public decision projection: reason, time and final flag only (FLOW-02).
    decisions:='[]'::jsonb;
    if d ? 'decision' then decisions:=decisions||jsonb_build_array(jsonb_build_object('reason',d->'decision'->>'reason','at',d->'decision'->>'at','final',coalesce((d->'decision'->>'approved')::boolean,false))); end if;
    if d ? 'appealDecision' then decisions:=decisions||jsonb_build_array(jsonb_build_object('reason',d->'appealDecision'->>'reason','at',d->'appealDecision'->>'at','final',true)); end if;
    receipt:=jsonb_build_object('reference',d->>'reference','status',d->>'status','student',jsonb_build_object('studentId','••••'||right(x.student_id,2)),'sessionIds',d->'sessionIds','canAppeal',d->>'status'='Rejected' and not(d ? 'appeal'),'decisions',decisions);
    return receipt;
  end if;
  if nullif(p_actor,'') is null then return jsonb_build_object('error','Administrator access is required.'); end if;
  select * into x from public.event_attendance_excuses where event_id=e.id and id=(p_payload->>'id')::uuid for update;
  if not found then return jsonb_build_object('error','Excuse was not found.'); end if;
  d:=x.data;
  if p_action='purge-attachment' then
    -- Retention runs from the decision that stands; undecided evidence is never purged.
    if d->>'status' in ('Submitted','Appealed') or coalesce(d->'appealDecision'->>'at',d->'decision'->>'at') is null or
      clock_timestamp()<(coalesce(d->'appealDecision'->>'at',d->'decision'->>'at'))::timestamptz+make_interval(days=>coalesce((d->'noticeEvidence'->>'attachmentRetentionDays')::integer,(e.data->>'attachmentRetentionDays')::integer,30))
    then return jsonb_build_object('error','Attachment retention has not ended.'); end if;
    d:=(d-'attachment')||jsonb_build_object('revision',(d->>'revision')::integer+1);
    update public.event_attendance_excuses set data=d where id=x.id;
    insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,p_actor,'excuse-attachment-purge','Configured attachment retention expired',d);
    return jsonb_build_object('ok',true);
  end if;
  if p_action<>'decide' then return jsonb_build_object('error','Unknown action.'); end if;
  if (p_payload->>'revision')::integer<>(d->>'revision')::integer then return jsonb_build_object('error','Excuse changed. Reload before deciding.'); end if;
  if d->>'status' not in ('Submitted','Appealed') then return jsonb_build_object('error','This excuse has already been decided.'); end if;
  reason:=trim(p_payload->>'reason');
  if reason is null or length(reason)<1 or length(reason)>4000 or jsonb_typeof(p_payload->'approved')<>'boolean' then return jsonb_build_object('error','Choose a decision and give a reason.'); end if;
  approved:=(p_payload->>'approved')::boolean; appealed:=d->>'status'='Appealed';
  same_officer:=appealed and d->'decision'->>'actor'=p_actor;
  decision:=jsonb_build_object('actor',p_actor,'reason',reason,'approved',approved,'at',clock_timestamp());
  d:=d||jsonb_build_object(case when appealed then 'appealDecision' else 'decision' end,decision,'status',case when appealed then case when approved then 'Appeal approved' else 'Appeal rejected' end else case when approved then 'Approved' else 'Rejected' end end,'revision',(d->>'revision')::integer+1);
  update public.event_attendance_excuses set data=d where id=x.id;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,p_actor,case when appealed then 'excuse-appeal-decision' else 'excuse-decision' end,reason,d);
  return jsonb_build_object('excuse',d)||case when same_officer then jsonb_build_object('warning','The original decider is resolving this appeal. Prefer another officer.') else '{}'::jsonb end;
end $$;

commit;
