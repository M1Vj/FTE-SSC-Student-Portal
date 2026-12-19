-- ATT upgrade only. Apply through the owner's later migration gate.
create table public.event_attendance_excuses (
  id uuid primary key,
  event_id uuid not null references public.event_attendance_events(id),
  reference text not null unique check (reference ~ '^FTEEX1:[A-Za-z0-9_-]{43}$'),
  student_id text not null,
  data jsonb not null check (data->>'status' in ('Submitted','Approved','Rejected','Appealed','Appeal approved','Appeal rejected'))
);
create index on public.event_attendance_excuses(event_id,student_id);
alter table public.event_attendance_excuses enable row level security;
revoke all on public.event_attendance_excuses from public,anon,authenticated;
grant select,insert,update,delete on public.event_attendance_excuses to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('event-attendance-excuses','event-attendance-excuses',false,5242880,array['application/pdf','image/png','image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- No anon/authenticated storage policies: uploads and preview use the guarded server.

create function public.guard_event_excuse_sessions()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists (
    select 1 from public.event_attendance_excuses x, jsonb_array_elements_text(x.data->'sessionIds') sid
    where x.event_id=new.id and not exists(select 1 from jsonb_array_elements(new.data->'sessions') s where s->>'id'=sid)
  ) then raise exception 'Sessions with excuses cannot be removed.'; end if;
  return new;
end $$;
revoke all on function public.guard_event_excuse_sessions() from public,anon,authenticated;
grant execute on function public.guard_event_excuse_sessions() to service_role;
create trigger event_excuse_session_guard before update of data on public.event_attendance_events
for each row execute function public.guard_event_excuse_sessions();

create function public.mutate_event_excuse(p_code text,p_action text,p_payload jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  e public.event_attendance_events;
  x public.event_attendance_excuses;
  d jsonb; canonical jsonb; submitted jsonb; receipt jsonb; chosen jsonb;
  sid text; student text; reason text; deadline timestamptz; last_end timestamptz;
  appealed boolean; same_officer boolean; approved boolean; decision jsonb;
begin
  select * into e from public.event_attendance_events where code=p_code for share;
  if not found or (p_actor is null and e.data->>'status'='draft') then return jsonb_build_object('error','Event was not found.'); end if;
  if p_action='submit' then
    if e.data->>'status'='draft' then return jsonb_build_object('error','Event was not found.'); end if;
    select max((s->>'closesAt')::timestamptz) into last_end from jsonb_array_elements(e.data->'sessions') s;
    deadline:=coalesce((e.data->>'excuseDeadline')::timestamptz,last_end+interval '7 days');
    if clock_timestamp()>deadline then return jsonb_build_object('error','The excuse submission deadline has passed. Ask an officer at the desk.'); end if;
    if e.data->'privacyNotice' is null or e.data->'privacyNotice'='null'::jsonb or
      (p_payload->'noticeEvidence'->>'noticeVersion') is distinct from (e.data->'privacyNotice'->>'version') or
      (p_payload->'noticeEvidence'->'notice') is distinct from (e.data->'privacyNotice') or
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
        (p_payload->'attachment'->>'size')::integer not between 1 and 5242880 then return jsonb_build_object('error','Invalid attachment.'); end if;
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
    receipt:=jsonb_build_object('reference',d->>'reference','status',d->>'status','student',jsonb_build_object('studentId','••••'||right(x.student_id,2)),'sessionIds',d->'sessionIds','canAppeal',d->>'status'='Rejected' and not(d ? 'appeal'));
    return receipt;
  end if;
  if nullif(p_actor,'') is null then return jsonb_build_object('error','Administrator access is required.'); end if;
  select * into x from public.event_attendance_excuses where event_id=e.id and id=(p_payload->>'id')::uuid for update;
  if not found then return jsonb_build_object('error','Excuse was not found.'); end if;
  d:=x.data;
  if p_action='purge-attachment' then
    if clock_timestamp()<(d->>'createdAt')::timestamptz+make_interval(days=>coalesce((d->'noticeEvidence'->>'attachmentRetentionDays')::integer,(e.data->>'attachmentRetentionDays')::integer,30)) then return jsonb_build_object('error','Attachment retention has not ended.'); end if;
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
revoke all on function public.mutate_event_excuse(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.mutate_event_excuse(text,text,jsonb,text) to service_role;
