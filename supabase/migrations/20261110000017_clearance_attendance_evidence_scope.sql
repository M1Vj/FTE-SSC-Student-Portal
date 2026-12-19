-- INACTIVE / UNAPPLIED. Keep previously approved attendance evidence scoped to
-- the canonical public event's current term and council. No grants, credentials,
-- roles, source data edits or activation are created by this migration.
begin;
create or replace function public.clearance_source_tokens_legacy(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; t public.clearance_template_versions; sources jsonb;
begin
  lock table public.admin_accounts, public.clearance_access_grants, public.clearance_template_versions,
    public.council_payables, public.council_payment_submissions,
    public.event_attendance_events, public.events, public.event_attendance_excuses,
    public.event_attendance_prepared_devices, public.event_attendance_records,
    public.event_attendance_registrations in share mode;
  if p_actor like 'officer:%' and not exists(select 1 from public.admin_accounts where id=substring(p_actor from 9)::uuid and council_id='fte-ssc' and active) then raise exception 'Clearance access is required.'; end if;
  select * into c from public.clearance_cases where id=p_case;
  if not found then raise exception 'Clearance access is required.'; end if;
  if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id and action='read' and active) then raise exception 'Clearance access is required.'; end if;
  select * into strict t from public.clearance_template_versions where template_id=c.template_id and revision=c.template_revision and term_id=c.term_id;
  if jsonb_typeof(t.definition->'requirements') is distinct from 'array' then raise exception 'Invalid clearance requirements.'; end if;
  with requirements as (select value r from jsonb_array_elements(t.definition->'requirements')),
  payable_ids as (select (r->>'sourceId')::uuid id from requirements where r->>'kind'='payment'),
  event_ids as (select (r->>'sourceId')::uuid id from requirements where r->>'kind'='attendance')
  select jsonb_build_object(
    'template',to_jsonb(t),
    'account',(select jsonb_build_object('id',a.id,'active',a.active,'epoch',a.session_epoch) from public.admin_accounts a where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc'),
    'grants',(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]') from public.clearance_access_grants g where g.subject=p_actor and g.term_id=c.term_id),
    'payables',(select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]') from public.council_payables p where p.id in(select id from payable_ids)),
    'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]') from public.council_payment_submissions p where p.payable_id in(select id from payable_ids) and (upper(btrim(p.student_id))=upper(btrim(c.student_id)) or nullif(btrim(p.student_id),'') is null or upper(btrim(p.data#>>'{identity,studentId}'))=upper(btrim(c.student_id)))),
    'events',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') from public.event_attendance_events e where e.id in(select id from event_ids)),
    'records',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') from public.event_attendance_records r where r.event_id in(select id from event_ids) and (upper(btrim(r.student->>'studentId'))=upper(btrim(c.student_id)) or nullif(btrim(r.student->>'studentId'),'') is null)),
    'registrations',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') from public.event_attendance_registrations r where r.event_id in(select id from event_ids) and (upper(btrim(r.student->>'studentId'))=upper(btrim(c.student_id)) or nullif(btrim(r.student->>'studentId'),'') is null)),
    'devices',(select coalesce(jsonb_agg(to_jsonb(d) order by d.event_id,d.actor,d.device_id),'[]') from public.event_attendance_prepared_devices d where d.event_id in(select id from event_ids)),
    'excuses',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') from public.event_attendance_excuses e where e.event_id in(select id from event_ids) and (upper(btrim(e.student_id))=upper(btrim(c.student_id)) or nullif(btrim(e.student_id),'') is null))
  ) into sources;
  -- Only attendance-linked cases acquire this new evidence input. Titles and
  -- other public presentation fields do not affect clearance decisions. The
  -- canonical linkage itself is already covered by each attendance row above.
  if exists(select 1 from jsonb_array_elements(t.definition->'requirements') r where r->>'kind'='attendance') then
    sources:=sources||jsonb_build_object('attendanceEventScopes',(
      select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'termId',e.term_id,'councilId',e.council_id) order by e.id),'[]'::jsonb)
      from public.events e where e.id in (
        select a.public_event_id from public.event_attendance_events a
        where a.id in (select (r->>'sourceId')::uuid from jsonb_array_elements(t.definition->'requirements') r where r->>'kind'='attendance')
      )
    ));
  end if;
  return jsonb_build_object(
    'evidenceToken',encode(sha256(convert_to((sources-'grants'-'account')::text,'UTF8')),'hex'),
    'transactionToken',encode(sha256(convert_to(sources::text,'UTF8')),'hex'));
end $$;

create or replace function public.clearance_read_scoped_source(
  p_case uuid, p_actor text, p_term text, p_requirement text, p_source uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  claims jsonb; c public.clearance_cases; t public.clearance_template_versions;
  plan jsonb; requirement jsonb; binding jsonb; payload jsonb; result jsonb;
  event_data jsonb; payable_data jsonb; selected_rows jsonb;
  records jsonb; registrations jsonb; excuses jsonb; devices bigint;
  target text; kind text; row_count bigint;
begin
  -- This is an authorization assertion, not JWT verification. PostgREST must
  -- authenticate the token and the issuer must control these private claims.
  claims := nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  if jsonb_typeof(claims) is distinct from 'object'
     or claims->>'role' is distinct from 'authenticated'
     or jsonb_typeof(claims->'sub') is distinct from 'string'
     or length(claims->>'sub') not between 1 and 200
     or claims->>'sub' ~ '[[:space:][:cntrl:]]'
     or claims->>'sub' ~ U&'[\0001-\001F\007F-\009F\00AD\0600-\0605\061C\06DD\070F\0890-\0891\08E2\180E\200B-\200F\202A-\202E\2060-\2064\2066-\206F\FEFF\FFF9-\FFFB\+0110BD\+0110CD\+013430-\+01343F\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0001\+0E0020-\+0E007F]'
     or jsonb_typeof(claims->'clearance_subject') is distinct from 'string'
     or claims->>'clearance_subject' is distinct from p_actor
     or p_actor is null or p_actor !~ '^(env|officer):[^[:space:]]+$'
     or length(p_actor)>200 then
    raise exception 'Clearance access is required.';
  end if;
  if p_actor like 'officer:%' and (
    jsonb_typeof(claims->'clearance_session_epoch') is distinct from 'string' or not exists (
    select 1 from public.admin_accounts a
    where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
      and claims->>'clearance_session_epoch'=a.session_epoch::text
  )) then raise exception 'Clearance access is required.'; end if;
  select * into c from public.clearance_cases where id=p_case;
  if not found or c.term_id is distinct from p_term or not exists (
    select 1 from public.clearance_access_grants g
    where g.subject=p_actor and g.term_id=c.term_id and g.action='read' and g.active
  ) then raise exception 'Clearance access is required.'; end if;
  select * into t from public.clearance_template_versions
    where template_id=c.template_id and revision=c.template_revision and term_id=c.term_id;
  if not found then raise exception 'Clearance source configuration needs review.'; end if;
  -- Case IDs remain strict ASCII institutional IDs. Stored source values do not:
  -- they are selected by the database's actual upper/btrim, never JavaScript.
  target := upper(btrim(c.student_id));
  if c.student_id is distinct from target or length(target) not between 1 and 64
     or target !~ '^[A-Z0-9][A-Z0-9._/-]*$' then
    raise exception 'Clearance source configuration needs review.';
  end if;
  plan := t.definition->'sourcePlan';
  if jsonb_typeof(plan) is distinct from 'object'
     or t.definition->>'id' is distinct from c.template_id
     or t.definition->'revision' is distinct from to_jsonb(c.template_revision)
     or t.definition->>'termId' is distinct from c.term_id
     or plan->>'templateId' is distinct from c.template_id
     or plan->'templateRevision' is distinct from to_jsonb(c.template_revision)
     or plan->>'termId' is distinct from c.term_id
     or plan->>'status' is distinct from 'approved'
     or jsonb_typeof(plan->'approvedBy') is distinct from 'string'
     or length(btrim(plan->>'approvedBy')) not between 1 and 500
     or jsonb_typeof(plan->'authorityReference') is distinct from 'string'
     or length(btrim(plan->>'authorityReference')) not between 1 and 500
     or jsonb_typeof(plan->'bindings') is distinct from 'array'
     or jsonb_typeof(plan->'reviewedStudentIds') is distinct from 'array'
     or jsonb_typeof(t.definition->'requirements') is distinct from 'array' then
    raise exception 'Clearance source configuration needs review.';
  end if;
  if jsonb_array_length(plan->'bindings')>100
     or jsonb_array_length(plan->'reviewedStudentIds')>10000
     or jsonb_array_length(t.definition->'requirements') not between 1 and 100
     or not (plan->'reviewedStudentIds' @> jsonb_build_array(c.student_id)) then
    raise exception 'Clearance source configuration needs review.';
  end if;
  -- Mirror source-plan text/ID checks without relying on database trim/case
  -- rules for authorization. All reviewed institutional IDs must be canonical.
  if exists (select 1 from jsonb_array_elements(plan->'reviewedStudentIds') v
      where jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 64
        or (v#>>'{}') !~ '^[A-Z0-9][A-Z0-9._/-]*$')
     or (select count(*) from jsonb_array_elements(plan->'reviewedStudentIds')) <>
        (select count(distinct v) from jsonb_array_elements(plan->'reviewedStudentIds') v)
     or exists (select 1 from unnest(array[plan->>'approvedBy',plan->>'authorityReference',p_requirement]) v
       where v is null or length(v) not between 1 and 500
         or v<>btrim(v,U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
         or v ~ U&'[\0001-\001F\007F-\009F\00AD\0600-\0605\061C\06DD\070F\0890-\0891\08E2\180E\200B-\200F\202A-\202E\2060-\2064\2066-\206F\FEFF\FFF9-\FFFB\+0110BD\+0110CD\+013430-\+01343F\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0001\+0E0020-\+0E007F]') then
    raise exception 'Clearance source configuration needs review.';
  end if;
  select count(*), jsonb_agg(r)->0 into row_count,requirement
    from jsonb_array_elements(t.definition->'requirements') r where r->>'id'=p_requirement;
  if row_count<>1 then raise exception 'Clearance source configuration needs review.'; end if;
  kind := requirement->>'kind';
  select count(*), jsonb_agg(b)->0 into row_count,binding
    from jsonb_array_elements(plan->'bindings') b where b->>'requirementId'=p_requirement;
  if row_count<>1 or kind is null or kind not in ('payment','attendance')
     or binding->>'kind' is distinct from kind
     or binding->>'sourceId' is distinct from p_source::text
     or requirement->>'sourceId' is distinct from p_source::text
     or p_source is null
     or (select count(*) from jsonb_array_elements(plan->'bindings') b
         where b->>'kind'=kind and b->>'sourceId'=p_source::text)<>1 then
    raise exception 'Clearance source configuration needs review.';
  end if;
  if kind='payment' then
    if jsonb_typeof(binding->'chargeCents') is distinct from 'number' then
      raise exception 'Clearance source configuration needs review.';
    end if;
    if (binding->>'chargeCents')::numeric<0
       or (binding->>'chargeCents')::numeric>9007199254740991
       or trunc((binding->>'chargeCents')::numeric)<>(binding->>'chargeCents')::numeric then
      raise exception 'Clearance source configuration needs review.';
    end if;
    -- Gate before constructing or reading any receipt payload. Reclassification
    -- or removal cannot expose receipts to a previously approved old-term case.
    if exists(select 1 from public.council_payables p where p.id=p_source and
      (jsonb_typeof(p.config->'termId') is distinct from 'string'
       or jsonb_typeof(p.config->'councilId') is distinct from 'string'
       or p.config->>'termId' is distinct from c.term_id or p.config->>'councilId' is distinct from 'fte-ssc')) then
      raise exception 'Clearance source configuration needs review.';
    end if;
    select jsonb_build_object('id',p.id,'version',p.version,
      'config',jsonb_build_object('id',p.config->'id','version',p.config->'version'))
      into payable_data from public.council_payables p where p.id=p_source;
    -- Preserve flattened and embedded values separately: callers MUST reject
    -- inconsistencies, including a target embedded ID under another flat ID.
    select count(*),coalesce(jsonb_agg(projected order by id),'[]'::jsonb)
      into row_count,selected_rows from (
      select p.id,jsonb_build_object('id',p.id,'payable_id',p.payable_id,
        'student_id',p.student_id,'payment_status',p.payment_status,'total_cents',p.total_cents,
        'data',jsonb_build_object('id',p.data->'id','payableId',p.data->'payableId',
          'identity',jsonb_build_object('studentId',p.data#>'{identity,studentId}'),
          'paymentStatus',p.data->'paymentStatus','totalCents',p.data->'totalCents',
          'paidCents',p.data->'paidCents')) projected
      from public.council_payment_submissions p where p.payable_id=p_source and (
        upper(btrim(p.student_id))=upper(btrim(c.student_id))
        or nullif(btrim(p.student_id),'') is null
        or upper(btrim(p.data#>>'{identity,studentId}'))=upper(btrim(c.student_id)))
      order by p.id limit 10001
    ) scoped;
    if row_count>10000 then raise exception 'Clearance source is too large to review.'; end if;
    payload := jsonb_build_object('payable',payable_data,'submissions',selected_rows);
  else
    if binding ? 'chargeCents' then raise exception 'Clearance source configuration needs review.'; end if;
    -- Recheck the current canonical public event scope before reading roster,
    -- records or excuses. An earlier catalog approval does not authorize a
    -- source that has since been unlinked or moved to another term/council.
    if exists(select 1 from public.event_attendance_events a where a.id=p_source and not exists(
      select 1 from public.events e where e.id=a.public_event_id
        and e.council_id='fte-ssc' and e.term_id=c.term_id
    )) then raise exception 'Clearance source configuration needs review.'; end if;
    select e.data into event_data from public.event_attendance_events e where e.id=p_source;
    if found then
      if jsonb_typeof(event_data->'roster') is distinct from 'array'
         or jsonb_typeof(event_data->'sessions') is distinct from 'array' then
        raise exception 'Clearance records are unavailable.';
      end if;
      if jsonb_array_length(event_data->'roster')>10000
         or jsonb_array_length(event_data->'sessions')>16 then
        raise exception 'Clearance source is too large to review.';
      end if;
      -- Event policy and roster are shared fingerprint inputs; retain their
      -- safe evidence fields, not PINs, names, emails or arbitrary JSON objects.
      select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into event_data
        from jsonb_each(event_data) where key=any(array[
          'title','date','venue','description','status','fields','authorityReference',
          'excuseDeadline','attachmentRetentionDays','finePerAbsenceCentavos','fineCapCentavos']);
      select event_data || jsonb_build_object(
        'roster',(select coalesce(jsonb_agg(jsonb_build_object(
          'studentId',s->'studentId','college',s->'college','program',s->'program',
          'year',s->'year','section',s->'section') order by n),'[]'::jsonb)
          from jsonb_array_elements(e.data->'roster') with ordinality x(s,n)),
        'sessions',(select coalesce(jsonb_agg(jsonb_build_object(
          'id',s->'id','title',s->'title','opensAt',s->'opensAt','closesAt',s->'closesAt') order by n),'[]'::jsonb)
          from jsonb_array_elements(e.data->'sessions') with ordinality x(s,n))) ||
        case when e.data ? 'requiredAttendees' then jsonb_build_object('requiredAttendees',
          jsonb_build_object('mode',e.data#>'{requiredAttendees,mode}',
            'college',e.data#>'{requiredAttendees,college}','program',e.data#>'{requiredAttendees,program}',
            'year',e.data#>'{requiredAttendees,year}','section',e.data#>'{requiredAttendees,section}'))
          else '{}'::jsonb end into event_data
        from public.event_attendance_events e where e.id=p_source;
    end if;
    select count(*),coalesce(jsonb_agg(projected order by id),'[]'::jsonb)
      into row_count,records from (
      select r.id,jsonb_build_object('id',r.id,'event_id',r.event_id,'session_id',r.session_id,
        'student',jsonb_build_object('studentId',r.student->'studentId'),
        'checked_at',r.checked_at,'source',r.source) projected
      from public.event_attendance_records r where r.event_id=p_source and (
        upper(btrim(r.student->>'studentId'))=upper(btrim(c.student_id))
        or nullif(btrim(r.student->>'studentId'),'') is null)
      order by r.id limit 10001
    ) scoped;
    if row_count>10000 then raise exception 'Clearance source is too large to review.'; end if;
    select count(*),coalesce(jsonb_agg(projected order by id),'[]'::jsonb)
      into row_count,registrations from (
      select r.id,jsonb_build_object('id',r.id,'event_id',r.event_id,
        'student',jsonb_build_object('studentId',r.student->'studentId')) projected
      from public.event_attendance_registrations r where r.event_id=p_source and (
        upper(btrim(r.student->>'studentId'))=upper(btrim(c.student_id))
        or nullif(btrim(r.student->>'studentId'),'') is null)
      order by r.id limit 10001
    ) scoped;
    if row_count>10000 then raise exception 'Clearance source is too large to review.'; end if;
    select count(*),coalesce(jsonb_agg(projected order by id),'[]'::jsonb)
      into row_count,excuses from (
      select e.id,jsonb_build_object('id',e.id,'event_id',e.event_id,'student_id',e.student_id,
        'data',jsonb_build_object('id',e.data->'id','eventId',e.data->'eventId',
          'student',jsonb_build_object('studentId',e.data#>'{student,studentId}'),
          'sessionIds',e.data->'sessionIds','status',e.data->'status')) projected
      from public.event_attendance_excuses e where e.event_id=p_source and (
        upper(btrim(e.student_id))=upper(btrim(c.student_id))
        or nullif(btrim(e.student_id),'') is null)
      order by e.id limit 10001
    ) scoped;
    if row_count>10000 then raise exception 'Clearance source is too large to review.'; end if;
    select count(*) into devices from (
      select 1 from public.event_attendance_prepared_devices d where d.event_id=p_source limit 10001
    ) scoped;
    if devices>10000 then raise exception 'Clearance source is too large to review.'; end if;
    select jsonb_build_object('event',(select jsonb_build_object(
      'id',e.id,'code',e.code,'revision',e.revision,'data',event_data)
      from public.event_attendance_events e where e.id=p_source),
      'records',records,'registrations',registrations,'excuses',excuses,
      'preparedDevices',devices) into payload;
  end if;
  -- Never return a private object smuggled under an expected scalar field.
  -- Null/non-string scalar IDs remain visible for the mapper's fail-closed check.
  if exists (
    select 1 from jsonb_path_query(payload, 'strict $.** ? (@.type() == "object")') obj,
      lateral jsonb_each(obj) field
    where (field.key=any(array['version','id','studentId','payableId','eventId','paymentStatus',
      'totalCents','paidCents','title','date','venue','description','status','authorityReference',
      'excuseDeadline','attachmentRetentionDays','finePerAbsenceCentavos','fineCapCentavos',
      'opensAt','closesAt','mode']) and jsonb_typeof(field.value) in ('array','object'))
      or (field.key=any(array['college','program','year','section','fields','sessionIds'])
        and (jsonb_typeof(field.value)='object' or (
          jsonb_typeof(field.value)='array' and jsonb_path_exists(field.value,
            '$[*] ? (@.type() == "array" || @.type() == "object")'))))
  ) or jsonb_path_exists(payload, '$.event.data.roster[*].* ? (@.type() == "array" || @.type() == "object")')
    then raise exception 'Clearance records are unavailable.'; end if;
  result := jsonb_build_object('caseId',c.id,'caseVersion',c.version,
    'templateId',c.template_id,'templateRevision',c.template_revision,'termId',c.term_id,
    'studentId',c.student_id,'requirementId',p_requirement,'sourceId',p_source,'kind',kind,
    'complete',true,'source',payload);
  if octet_length(result::text)>4194304 then
    raise exception 'Clearance source is too large to review.';
  end if;
  return result;
end $$;
-- CREATE OR REPLACE preserves existing isolated role grants. Private token
-- enumeration remains owner-only; shared web/service roles remain denied.
revoke all on function public.clearance_source_tokens_legacy(uuid,text),
  public.clearance_read_scoped_source(uuid,text,text,text,uuid)
  from public,anon,authenticated,service_role;
commit;
