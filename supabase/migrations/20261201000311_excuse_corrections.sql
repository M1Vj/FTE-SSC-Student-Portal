begin;

create or replace function public.mutate_event_excuse(p_code text,p_action text,p_payload jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  e public.event_attendance_events;
  x public.event_attendance_excuses;
  d jsonb; canonical jsonb; submitted jsonb; receipt jsonb; chosen jsonb;
  sid text; student text; reason text; deadline timestamptz; last_end timestamptz;
  appealed boolean; correcting boolean; same_officer boolean; approved boolean; decision jsonb; decisions jsonb;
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
        p_payload->'attachment'->>'contentType' not in ('application/pdf','image/png','image/jpeg','image/webp') or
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
  if jsonb_typeof(p_payload->'revision') is distinct from 'number'
    or p_payload->>'revision' is distinct from d->>'revision'
  then return jsonb_build_object('error','Excuse changed. Reload before deciding.'); end if;
  correcting:=d->>'status' not in ('Submitted','Appealed');
  reason:=regexp_replace(p_payload->>'reason', '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if jsonb_typeof(p_payload->'approved') is distinct from 'boolean'
    or jsonb_typeof(p_payload->'reason') is distinct from 'string'
  then return jsonb_build_object('error','Choose a decision and give a reason.'); end if;
  if correcting then
    perform 1 from public.admin_settings
      where council_id = 'fte-ssc' and allow_corrections for share;
    if not found then return jsonb_build_object('error','Corrections are turned off in Settings.'); end if;
    if length(reason) not between 10 and 500
    then return jsonb_build_object('error','Give a reason of 10 to 500 characters.'); end if;
  elsif length(reason) not between 1 and 4000 then
    return jsonb_build_object('error','Choose a decision and give a reason.');
  end if;
  approved:=(p_payload->>'approved')::boolean;
  appealed:=d->>'status'='Appealed' or d ? 'appealDecision';
  same_officer:=not correcting and appealed and d->'decision'->>'actor'=p_actor;
  decision:=jsonb_build_object('actor',p_actor,'reason',reason,'approved',approved,'at',clock_timestamp());
  d:=d||jsonb_build_object(case when appealed then 'appealDecision' else 'decision' end,decision,'status',case when appealed then case when approved then 'Appeal approved' else 'Appeal rejected' end else case when approved then 'Approved' else 'Rejected' end end,'revision',(d->>'revision')::integer+1);
  update public.event_attendance_excuses set data=d where id=x.id;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot) values(e.id,p_actor,case when correcting then 'excuse-correction' when appealed then 'excuse-appeal-decision' else 'excuse-decision' end,reason,d);
  return jsonb_build_object('excuse',d)||case when same_officer then jsonb_build_object('warning','The original decider is resolving this appeal. Prefer another officer.') else '{}'::jsonb end;
end $$;
revoke all on function public.mutate_event_excuse(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.mutate_event_excuse(text,text,jsonb,text) to service_role;

commit;
