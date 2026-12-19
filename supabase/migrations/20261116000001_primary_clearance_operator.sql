-- Primary setup authority only. No account, grants, policy, roster or signoffs are seeded.
begin;
alter table public.clearance_access_grants drop constraint clearance_access_grants_subject_check;
alter table public.clearance_access_grants add constraint clearance_access_grants_subject_check
 check (subject ~ '^(env|officer):[^[:space:]]+$' or subject ~ '^primary:[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$');

-- Nested owner-only helper. Both application pools retain their exact EXECUTE
-- allowlists. Account row SHARE locks fence disable/password/epoch updates until
-- the surrounding operator transaction commits; no service identity is exposed.
create function public.clearance_assert_operator_session(p_actor text)
returns bigint language plpgsql security definer set search_path='' as $$
declare claims jsonb; epoch bigint;
begin
 claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
 if jsonb_typeof(claims) is distinct from 'object'
 or claims->>'role' is distinct from 'authenticated'
 or claims->>'sub' is distinct from p_actor
 or claims->>'clearance_subject' is distinct from p_actor
 or p_actor is null or p_actor !~ '^(env|officer|primary):[^[:space:][:cntrl:]]{1,190}$'
 then raise exception 'Operator session required'; end if;
 if p_actor like 'primary:%' then
  if p_actor !~ '^primary:[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  or jsonb_typeof(claims->'clearance_session_epoch') is distinct from 'string'
  then raise exception 'Operator session required'; end if;
  select a.session_epoch into epoch from public.admin_primary_accounts a
   where 'primary:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
   and a.session_epoch::text=claims->>'clearance_session_epoch' for share of a;
  if not found then raise exception 'Operator session required'; end if;
 elsif p_actor like 'officer:%' then
  select a.session_epoch into epoch from public.admin_accounts a
   where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
   and jsonb_typeof(claims->'clearance_session_epoch')='string'
   and a.session_epoch::text=claims->>'clearance_session_epoch' for share of a;
  if not found then raise exception 'Operator session required'; end if;
 elsif claims ? 'clearance_session_epoch' then
  raise exception 'Operator session required';
 end if;
 return epoch;
end $$;
revoke all on function public.clearance_assert_operator_session(text) from public,anon,authenticated,service_role;

create or replace function public.clearance_assert_roster_plan_access(p_actor text,p_term text)
returns void language plpgsql security definer set search_path='' as $$
declare grant_count integer;
begin
  perform public.clearance_assert_operator_session(p_actor);
  if p_term is null or length(p_term) not between 1 and 200 or p_term<>btrim(p_term) or p_term ~ '[[:cntrl:]]'
  then raise exception 'Roster plan access required'; end if;
  -- Lock relevant permissions until this transaction ends; no super-admin shortcut.
  select count(*) into grant_count from (
    select distinct g.action from public.clearance_access_grants g
    where g.subject=p_actor and g.term_id=p_term and g.active and g.action in ('read','configure')
  ) granted;
  if grant_count<>2 then raise exception 'Roster plan access required'; end if;
  perform 1 from public.clearance_access_grants g
    where g.subject=p_actor and g.term_id=p_term and g.active and g.action in ('read','configure') for share;
  -- Recheck after waiting on a concurrent permission change.
  if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=p_term and active and action='read')
    or not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=p_term and active and action='configure')
  then raise exception 'Roster plan access required'; end if;
end $$;

create or replace function public.clearance_roster_journal(p_actor text,p_scope text,p_epoch bigint,p_op text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb; r public.clearance_roster_recovery_journal; expected jsonb; req jsonb; answer jsonb; lim integer; cursor_id uuid; verified_epoch bigint;
begin
  claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  verified_epoch:=public.clearance_assert_operator_session(p_actor);
  if claims->>'clearance_recovery_scope' is distinct from p_scope
    or p_scope is null or p_scope !~ '^[A-Za-z0-9_-]{8,200}$'
    or jsonb_typeof(p_data) is distinct from 'object'
    or verified_epoch is distinct from p_epoch
  then raise exception 'Journal access required'; end if;
  if p_op='list' then
    lim:=(p_data->>'limit')::integer;
    cursor_id:=nullif(p_data->>'after','')::uuid;
    if lim is null or lim not between 1 and 20 then raise exception 'Invalid journal page'; end if;
    -- Applied records leave pending pages only when an exact committed receipt exists.
    -- They remain readable forever; unresolved/expired drafts are never auto-evicted.
    select coalesce(jsonb_agg(x.record order by x.handle),'[]'::jsonb) into answer from (
      select j.handle,jsonb_build_object('handle',j.handle,'actor',j.actor,'sessionScope',j.session_scope,'epoch',j.epoch,
        'termId',j.term_id,'stageId',j.stage_id,'applicationId',j.application_id,'application',j.application) as record
      from public.clearance_roster_recovery_journal j
      where j.actor=p_actor and j.session_scope=p_scope and j.epoch is not distinct from p_epoch
        and (cursor_id is null or j.handle>cursor_id)
        and exists(select 1 from public.clearance_access_grants g where g.subject=p_actor and g.term_id=j.term_id and g.active and g.action='read')
        and exists(select 1 from public.clearance_access_grants g where g.subject=p_actor and g.term_id=j.term_id and g.active and g.action='configure')
        and not exists(select 1 from public.clearance_roster_import_receipts a where a.actor=j.actor and a.term_id=j.term_id
          and a.request_id=j.application_id::text and a.plan_id::text=j.application->>'planId' and a.payload_digest=j.application->>'digest')
      order by j.handle limit lim
    ) x;
    -- Revalidate/lock permissions for every returned term before response.
    for expected in select value from jsonb_array_elements(answer) loop
      perform public.clearance_assert_roster_plan_access(p_actor,expected->>'termId');
    end loop;
    return answer;
  end if;
  if p_op='insert' then
    expected:=p_data;
    if (select count(*) from jsonb_object_keys(expected))<>8 or expected->>'actor' is distinct from p_actor
      or expected->>'sessionScope' is distinct from p_scope or expected->'epoch' is distinct from coalesce(to_jsonb(p_epoch),'null'::jsonb)
      or expected->'application' is distinct from 'null'::jsonb then raise exception 'Invalid journal record'; end if;
    perform public.clearance_assert_roster_plan_access(p_actor,expected->>'termId');
    insert into public.clearance_roster_recovery_journal(handle,actor,session_scope,epoch,term_id,stage_id,application_id)
      values((expected->>'handle')::uuid,p_actor,p_scope,p_epoch,expected->>'termId',(expected->>'stageId')::uuid,(expected->>'applicationId')::uuid);
    return 'true'::jsonb;
  end if;
  select * into r from public.clearance_roster_recovery_journal where handle=(p_data->>'handle')::uuid
    and actor=p_actor and session_scope=p_scope and epoch is not distinct from p_epoch for update;
  if not found then return 'null'::jsonb; end if;
  perform public.clearance_assert_roster_plan_access(p_actor,r.term_id);
  expected:=jsonb_build_object('handle',r.handle,'actor',r.actor,'sessionScope',r.session_scope,'epoch',r.epoch,
    'termId',r.term_id,'stageId',r.stage_id,'applicationId',r.application_id,'application',r.application);
  if p_op='read' then return expected; end if;
  if p_op='claim' then
    if p_data->'record' is distinct from expected or r.application is not null then return 'false'::jsonb; end if;
    req:=p_data->'request';
    if jsonb_typeof(req) is distinct from 'object' or (select count(*) from jsonb_object_keys(req))<>4
      or req->>'termId' is distinct from r.term_id or req->>'requestId' is distinct from r.application_id::text
      or req->>'digest' is null or req->>'digest' !~ '^[a-f0-9]{64}$'
      or req->>'planId' is null or req->>'planId' !~ '^[a-f0-9-]{36}$'
    then raise exception 'Invalid application claim'; end if;
    perform public.clearance_assert_roster_import_access(p_actor,r.term_id);
    perform 1 from public.clearance_roster_plans where id=(req->>'planId')::uuid and actor=p_actor
      and term_id=r.term_id and request_id=r.stage_id::text and payload_digest=req->>'digest' and expires_at>now() for share;
    if not found then raise exception 'Stored draft required'; end if;
    update public.clearance_roster_recovery_journal set application=req where handle=r.handle;
    return 'true'::jsonb;
  end if;
  raise exception 'Unsupported journal operation';
end $$;

create or replace function public.clearance_operator_context(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare term_row public.academic_terms; rev bigint; result jsonb; grants jsonb; identities jsonb; memberships jsonb; payments jsonb; attendance jsonb;
begin
 if p_actor is null or p_actor !~ '^(officer|primary):[a-f0-9-]{36}$' or p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) then raise exception 'Operator scope required'; end if;
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 -- Match operational ordering: auth/source, configuration, roster. Serialize
 -- operator setup before configuration head updates; no nested pool checkout.
 lock table public.academic_terms,public.council_payables,public.event_attendance_events,public.events in share mode;
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share row exclusive mode;
 select revision into strict rev from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select * into strict term_row from public.academic_terms where id=p_term and council_id='fte-ssc';
 if (select count(*) from public.clearance_roster_memberships where term_id=p_term)>5000 then raise exception 'Operator roster requires bounded scope'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('subject',subject,'termId',term_id,'action',action,'role',signoff_role,'active',active) order by id),'[]'::jsonb) into grants from public.clearance_access_grants where subject=p_actor and term_id=p_term;
 select coalesce(jsonb_agg(jsonb_build_object('studentId',i.student_id,'name',i.display_name) order by i.student_id),'[]'::jsonb) into identities from public.clearance_roster_identities i join public.clearance_roster_memberships m using(student_id) where m.term_id=p_term;
 select coalesce(jsonb_agg(jsonb_build_object('termId',term_id,'studentId',student_id) order by student_id),'[]'::jsonb) into memberships from public.clearance_roster_memberships where term_id=p_term;
 if jsonb_array_length(identities)<>jsonb_array_length(memberships) then raise exception 'Roster identity missing'; end if;
 -- No term inference from dates/names. Unmapped or variable-price sources are
 -- deliberately unavailable for automatic policy approval.
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',config->>'title','version',version,'chargeCents',(config->>'priceCents')::bigint) order by id),'[]'::jsonb) into payments
 from public.council_payables where jsonb_typeof(config->'termId')='string' and jsonb_typeof(config->'councilId')='string' and config->>'councilId'='fte-ssc' and config->>'termId'=p_term
 and config->>'id'=id::text and config->'version'=to_jsonb(version) and config->>'pricing'='fixed' and jsonb_typeof(config->'priceCents')='number'
 and case when config->>'priceCents' ~ '^[0-9]{1,9}$' then (config->>'priceCents')::bigint between 1 and 100000000 else false end
 and jsonb_typeof(config->'title')='string' and length(config->>'title') between 1 and 200;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.data->>'title','revision',a.revision) order by a.id),'[]'::jsonb) into attendance
 from public.event_attendance_events a join public.events e on e.id=a.public_event_id
 where e.council_id='fte-ssc' and e.term_id=p_term and jsonb_typeof(a.data->'title')='string' and length(a.data->>'title') between 1 and 200;
 if jsonb_array_length(payments)>100 or jsonb_array_length(attendance)>100 then raise exception 'Operator source catalog requires bounded scope'; end if;
 result:=jsonb_build_object('actor',p_actor,'term',jsonb_build_object('id',p_term,'label',term_row.name||' AY '||term_row.academic_year),'templateId',p_template,'grants',grants,'roster',jsonb_build_object('revision',rev,'identities',identities,'memberships',memberships),'sources',jsonb_build_object('payments',payments,'attendance',attendance));
 if octet_length(result::text)>2097152 then raise exception 'Operator context too large'; end if;
 return result||jsonb_build_object('proof',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
end $$;
commit;
