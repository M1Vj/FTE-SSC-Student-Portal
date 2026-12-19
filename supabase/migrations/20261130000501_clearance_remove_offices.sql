begin;

create or replace function public.clearance_account_session_can_access(p_actor text,p_term text)
returns boolean language sql stable security definer set search_path='' as $$
  with session_claims as (
    select nullif(current_setting('request.jwt.claims',true),'')::jsonb as claims
  )
  select coalesce((
    select jsonb_typeof(claims)='object'
      and claims->>'role'='authenticated'
      and claims->>'sub'=p_actor
      and claims->>'clearance_subject'=p_actor
      and claims->>'clearance_term'=p_term
      and jsonb_typeof(claims->'clearance_session_epoch')='string'
      and exists(select 1 from public.academic_terms where id=p_term and council_id='fte-ssc')
      and (
        exists(select 1 from public.admin_accounts a
          where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
            and 'clearance'=any(a.sections) and a.session_epoch::text=claims->>'clearance_session_epoch')
        or exists(select 1 from public.admin_primary_accounts a
          where 'primary:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
            and a.session_epoch::text=claims->>'clearance_session_epoch')
      )
    from session_claims
  ),false);
$$;

create or replace function public.clearance_effective_grants(p_actor text,p_term text)
returns setof public.clearance_access_grants language sql stable security definer set search_path='' as $$
  select null::uuid,p_actor,p_term,section_action,null::text,true,1::bigint,null::timestamptz
  from unnest(array['read','configure','sign_all']||
    case when p_actor like 'primary:%' then array['override','revoke','verify_manual','resolve_request']
      else array[]::text[] end) as derived(section_action)
  where public.clearance_account_session_can_access(p_actor,p_term);
$$;

update public.clearance_access_grants set active=false, version=version+1 where active;

revoke all on function public.clearance_account_session_can_access(text,text),
  public.clearance_effective_grants(text,text)
  from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

create or replace function public.clearance_assert_roster_plan_access(p_actor text,p_term text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.clearance_assert_operator_session(p_actor);
  if p_term is null or length(p_term) not between 1 and 200 or p_term<>btrim(p_term) or p_term ~ '[[:cntrl:]]'
    or not public.clearance_account_session_can_access(p_actor,p_term)
  then raise exception 'Roster plan access required'; end if;
end $$;

create or replace function public.clearance_assert_roster_import_access(p_actor text,p_term text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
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
    or not public.clearance_account_session_can_access(p_actor,claims->>'clearance_term')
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
        and public.clearance_account_session_can_access(p_actor,j.term_id)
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
declare term_row public.academic_terms; rev bigint; result jsonb; grants jsonb; identities jsonb; memberships jsonb; payments jsonb; attendance jsonb; payment_policy jsonb; selected_configuration jsonb; selected_approval jsonb;
begin
 if p_actor is null or p_actor !~ '^(officer|primary):[a-f0-9-]{36}$' or p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) then raise exception 'Operator scope required'; end if;
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  payment_policy:=public.clearance_payment_policy_context(p_term);
 -- Match operational ordering: auth/source, configuration, roster. Serialize
 -- operator setup before configuration head updates; no nested pool checkout.
 lock table public.academic_terms,public.council_payables,public.event_attendance_events,public.events in share mode;
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share row exclusive mode;
 select revision into strict rev from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select * into strict term_row from public.academic_terms where id=p_term and council_id='fte-ssc';
 if (select count(*) from public.clearance_roster_memberships where term_id=p_term)>5000 then raise exception 'Operator roster requires bounded scope'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('subject',subject,'termId',term_id,'action',action,'role',signoff_role,'active',active) order by id),'[]'::jsonb) into grants from public.clearance_effective_grants(p_actor,p_term);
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
  if payment_policy->>'mode'='all_payables' then payments:=payment_policy->'sources'; end if;
  if jsonb_array_length(payments)>100 or jsonb_array_length(attendance)>100 then raise exception 'Operator source catalog requires bounded scope'; end if;
  result:=jsonb_build_object('actor',p_actor,'term',jsonb_build_object('id',p_term,'label',term_row.name||' AY '||term_row.academic_year),'templateId',p_template,'grants',grants,'roster',jsonb_build_object('revision',rev,'identities',identities,'memberships',memberships),'sources',jsonb_build_object('payments',payments,'attendance',attendance));
  if payment_policy->>'mode'='all_payables' then
   select h.state into selected_configuration from public.clearance_configuration_history h
    join public.clearance_configuration_heads head using(template_id,term_id,generation) where head.term_id=p_term and head.template_id=p_template;
   payment_policy:=payment_policy||jsonb_build_object('activeApprovalCurrent',null);
   if jsonb_typeof(selected_configuration->'active')='object' then
    begin
     select approved into strict selected_approval from jsonb_array_elements(selected_configuration->'approvals') approved
      where approved->'revision'=selected_configuration->'active'->'revision' and approved->>'digest'=selected_configuration->'active'->>'digest';
     perform public.clearance_assert_payment_policy(p_term,selected_approval->'template',true);
     payment_policy:=payment_policy||jsonb_build_object('activeApprovalCurrent',true);
    exception when others then payment_policy:=payment_policy||jsonb_build_object('activeApprovalCurrent',false);
    end;
   end if;
   result:=result||jsonb_build_object('paymentPolicy',payment_policy-'sources');
  end if;
 if octet_length(result::text)>2097152 then raise exception 'Operator context too large'; end if;
 return result||jsonb_build_object('proof',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
end $$;

create or replace function public.clearance_configuration_save(p_actor text,p_term text,p_template text,p_generation bigint,p_state jsonb,p_payload text)
returns bigint language plpgsql security definer set search_path='' as $$
declare locked jsonb; previous jsonb; v integer; a integer; n integer; event jsonb; entry jsonb; next_generation bigint; payment_policy jsonb;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 perform public.clearance_payment_policy_context(p_term);
 locked:=public.clearance_configuration_lock(p_actor,p_term,p_template);
 if (locked->>'generation')::bigint is distinct from p_generation then raise exception 'Configuration generation conflict'; end if;
 previous:=locked->'state';
 if p_payload is not null and octet_length(p_payload)>2097152 then raise exception 'Payload too large'; end if;
 if jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>2097152
 or jsonb_typeof(p_state->'versions') is distinct from 'array' or jsonb_typeof(p_state->'approvals') is distinct from 'array' or jsonb_typeof(p_state->'audit') is distinct from 'array'
 then raise exception 'Invalid configuration state'; end if;
 v:=jsonb_array_length(previous->'versions'); a:=jsonb_array_length(previous->'approvals'); n:=jsonb_array_length(previous->'audit');
 if jsonb_array_length(p_state->'audit')<>n+1 then raise exception 'Exactly one audit event required'; end if;
 for i in 0..n-1 loop
  if p_state->'audit'->i is distinct from previous->'audit'->i then raise exception 'Audit history is immutable'; end if;
 end loop;
 for i in 0..v-1 loop
  if p_state->'versions'->i is distinct from previous->'versions'->i then raise exception 'Draft history is immutable'; end if;
 end loop;
 for i in 0..a-1 loop
  if p_state->'approvals'->i is distinct from previous->'approvals'->i then raise exception 'Approval history is immutable'; end if;
 end loop;
 event:=p_state->'audit'->n;
 if event->>'actor' is distinct from p_actor or event->>'digest' !~ '^[a-f0-9]{64}$' or event->>'digest' is null then raise exception 'Invalid audit actor/digest'; end if;
 if event->>'action'='stage' then
  entry:=p_state->'versions'->v;
  if p_payload is null or p_payload::jsonb is distinct from entry->'draft' or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from entry->>'digest' then raise exception 'Draft digest mismatch'; end if;
  if jsonb_array_length(p_state->'versions')<>v+1 or jsonb_array_length(p_state->'approvals')<>a or p_state->'active' is distinct from previous->'active'
   or (entry->>'revision')::integer is distinct from v+1 or entry->>'actor' is distinct from p_actor
   or entry->>'digest' is distinct from event->>'digest' or entry->'revision' is distinct from event->'revision'
   or entry->'draft'->'template'->>'id' is distinct from p_template or entry->'draft'->'template'->>'termId' is distinct from p_term
   or entry->'draft'->'template'->'revision' is distinct from entry->'revision'
   or entry->'draft'->'template'->'signoffRoles' is distinct from '["FTE SSC"]'::jsonb
   or entry->'draft'->'template'->'sourcePlan'->>'status' is distinct from 'draft'
   or entry->'draft'->'publishable' is distinct from 'false'::jsonb
  then raise exception 'Invalid staged version'; end if;
 elsif event->>'action'='approve' then
  entry:=p_state->'approvals'->a;
  if v<1 then raise exception 'A staged version is required'; end if;
  if p_payload is null or p_payload::jsonb is distinct from entry->'template' or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from entry->>'digest' then raise exception 'Approval digest mismatch'; end if;
  if jsonb_array_length(p_state->'versions')<>v or jsonb_array_length(p_state->'approvals')<>a+1 or p_state->'active' is distinct from previous->'active'
   or (entry->>'revision')::integer is distinct from v or entry->>'actor' is distinct from p_actor
   or entry->>'draftDigest' is distinct from previous->'versions'->(v-1)->>'digest'
   or entry->>'digest' is distinct from event->>'digest' or entry->'revision' is distinct from event->'revision'
   or entry->'template'->>'id' is distinct from p_template or entry->'template'->>'termId' is distinct from p_term
   or entry->'template'->'revision' is distinct from entry->'revision'
   or entry->'template'->'sourcePlan'->>'status' is distinct from 'approved'
   or entry->'template'->'sourcePlan'->>'approvedBy' is distinct from p_actor
   or ((entry->'template') - 'sourcePlan') is distinct from ((previous->'versions'->(v-1)->'draft'->'template') - 'sourcePlan')
   or ((entry->'template'->'sourcePlan') - array['status','approvedBy','authorityReference','reviewedStudentIds']) is distinct from ((previous->'versions'->(v-1)->'draft'->'template'->'sourcePlan') - array['status','approvedBy','authorityReference','reviewedStudentIds'])
   or exists(select 1 from jsonb_array_elements(previous->'approvals') x where x->'revision'=entry->'revision')
  then raise exception 'Invalid approved version'; end if;
 payment_policy:=public.clearance_assert_payment_policy(p_term,entry->'template',false);
 if payment_policy is not null then
  if exists(select 1 from jsonb_array_elements(previous->'versions'->(v-1)->'draft'->'planning'->'manualVerificationProposals') proposal
    where proposal->'enabled' is distinct from 'false'::jsonb) then raise exception 'All-payables policy cannot substitute off-system verification'; end if;
  insert into public.clearance_payment_policy_approvals(term_id,template_id,template_revision,policy_revision,catalog_digest,template_digest)
   values(p_term,p_template,(entry->>'revision')::bigint,(payment_policy->>'revision')::bigint,payment_policy->>'sourceDigest',encode(sha256(convert_to((entry->'template')::text,'UTF8')),'hex'));
 end if;
 elsif event->>'action'='publish' then
  if v<1 or p_payload is not null then raise exception 'A reviewed version is required'; end if;
  if jsonb_array_length(p_state->'versions')<>v or jsonb_array_length(p_state->'approvals')<>a
   or (event->>'revision')::integer is distinct from v or p_state->'active'->'revision' is distinct from event->'revision'
   or p_state->'active'->>'digest' is distinct from event->>'digest' or p_state->'active' is not distinct from previous->'active'
   or not exists(select 1 from jsonb_array_elements(previous->'approvals') x where x->'revision'=event->'revision' and x->>'digest'=event->>'digest')
  then raise exception 'Invalid published version'; end if;
  select approved_entry into strict entry from jsonb_array_elements(previous->'approvals') approved_entry where approved_entry->'revision'=event->'revision' and approved_entry->>'digest'=event->>'digest';
 perform public.clearance_assert_payment_policy(p_term,entry->'template',true);
 else raise exception 'Unknown configuration transition'; end if;
 next_generation:=p_generation+1;
 insert into public.clearance_configuration_history(template_id,term_id,generation,state,actor) values(p_template,p_term,next_generation,p_state,p_actor);
 update public.clearance_configuration_heads set generation=next_generation where template_id=p_template and term_id=p_term;
 return next_generation;
end $$;

create or replace function public.clearance_read_officer_context(p_actor text,p_term text,p_template text,p_revision bigint,p_operation text,p_case uuid default null,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare definition jsonb; document jsonb; approval jsonb; roster_revision bigint; result jsonb; payment_policy jsonb;
begin
 if p_term is null or length(p_term) not between 1 and 200
   or p_template is null or length(p_template) not between 1 and 200
   or p_revision is null or p_revision not between 1 and 9007199254740991
   or p_operation is null or p_operation not in ('inputs','cases','student','grants')
 then raise exception 'Clearance access is required.'; end if;
 lock table public.admin_accounts,public.admin_primary_accounts,public.clearance_access_grants in share mode;
 if not public.clearance_account_session_can_access(p_actor,p_term)
 then raise exception 'Clearance access is required.'; end if;
 payment_policy:=public.clearance_payment_policy_context(p_term);
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share mode;
 select revision into strict roster_revision from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select t.definition into strict definition from public.clearance_template_versions t
 where t.template_id=p_template and t.term_id=p_term and t.revision=p_revision;
 select v.state into strict document from public.clearance_configuration_heads h
 join public.clearance_configuration_history v using(template_id,term_id,generation)
 where h.template_id=p_template and h.term_id=p_term;
 if document->'active'->'revision' is distinct from to_jsonb(p_revision)
 or jsonb_typeof(document->'active'->'digest') is distinct from 'string'
 or document->'active'->>'digest' !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(document->'approvals') is distinct from 'array'
 or definition->'sourcePlan'->>'status' is distinct from 'approved'
 or jsonb_typeof(definition->'sourcePlan'->'reviewedStudentIds') is distinct from 'array'
 then raise exception 'Approved clearance configuration unavailable.'; end if;
 if (select count(*) from jsonb_array_elements(document->'approvals') a where a->'revision'=to_jsonb(p_revision) and a->>'digest'=document->'active'->>'digest')<>1
 then raise exception 'Approved clearance configuration unavailable.'; end if;
 select a into strict approval from jsonb_array_elements(document->'approvals') a where a->'revision'=to_jsonb(p_revision) and a->>'digest'=document->'active'->>'digest';
 if approval->'template' is distinct from definition or jsonb_array_length(definition->'sourcePlan'->'reviewedStudentIds')>1000
 then raise exception 'Approved clearance configuration unavailable.'; end if;
  perform public.clearance_assert_payment_policy(p_term,definition,true);
  if p_operation='grants' then
   if p_case is not null or p_after is not null then raise exception 'Invalid read scope.'; end if;
   return coalesce((select jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id) from public.clearance_effective_grants(p_actor,p_term) g where (payment_policy->>'mode'<>'all_payables' or g.action not in ('override','verify_manual'))),'[]'::jsonb);
 elsif p_operation='inputs' then
   if p_after is not null then raise exception 'Invalid read scope.'; end if;
   return jsonb_build_object('configuration',jsonb_build_object('active',document->'active','approval',approval),
    'roster',jsonb_build_object('revision',roster_revision,
      'identities',coalesce((select jsonb_agg(jsonb_build_object('studentId',i.student_id,'name',i.display_name) order by i.student_id)
        from public.clearance_roster_identities i join public.clearance_roster_memberships m using(student_id)
        where m.term_id=p_term and (p_case is null or exists(select 1 from public.clearance_cases c where c.id=p_case and c.student_id=i.student_id and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision)) and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(i.student_id)),'[]'::jsonb),
      'memberships',coalesce((select jsonb_agg(jsonb_build_object('studentId',m.student_id,'termId',m.term_id) order by m.student_id)
        from public.clearance_roster_memberships m where m.term_id=p_term
        and (p_case is null or exists(select 1 from public.clearance_cases c where c.id=p_case and c.student_id=m.student_id and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision))
        and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(m.student_id)),'[]'::jsonb)));
 elsif p_operation='cases' then
   if p_case is not null then raise exception 'Invalid read scope.'; end if;
   select coalesce(jsonb_agg(q.id order by q.id),'[]'::jsonb) into result from (
     select c.id from public.clearance_cases c join public.clearance_roster_memberships m on m.term_id=c.term_id and m.student_id=c.student_id
     join public.clearance_roster_identities i on i.student_id=c.student_id
     where c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision
       and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id)
       and (p_after is null or c.id>p_after) order by c.id limit 26
   ) q; return result;
 else
   if p_case is null or p_after is not null then raise exception 'Invalid read scope.'; end if;
   select jsonb_build_object('studentId',i.student_id,'name',i.display_name,'program','','year','') into result
    from public.clearance_cases c join public.clearance_roster_memberships m on m.term_id=c.term_id and m.student_id=c.student_id
    join public.clearance_roster_identities i on i.student_id=c.student_id
    where c.id=p_case and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision
    and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id);
   if result is null then raise exception 'Clearance access is required.'; end if;
   return result;
 end if;
end $$;

create or replace function public.clearance_source_tokens_legacy(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; t public.clearance_template_versions; sources jsonb;
begin
  lock table public.admin_accounts, public.admin_primary_accounts, public.clearance_access_grants, public.clearance_template_versions,
    public.council_payables, public.council_payment_submissions,
    public.event_attendance_events, public.events, public.event_attendance_excuses,
    public.event_attendance_prepared_devices, public.event_attendance_records,
    public.event_attendance_registrations in share mode;
  select * into c from public.clearance_cases where id=p_case;
  if not found or not public.clearance_account_session_can_access(p_actor,c.term_id)
  then raise exception 'Clearance access is required.'; end if;
  select * into strict t from public.clearance_template_versions where template_id=c.template_id and revision=c.template_revision and term_id=c.term_id;
  if jsonb_typeof(t.definition->'requirements') is distinct from 'array' then raise exception 'Invalid clearance requirements.'; end if;
  with requirements as (select value r from jsonb_array_elements(t.definition->'requirements')),
  payable_ids as (select (r->>'sourceId')::uuid id from requirements where r->>'kind'='payment'),
  event_ids as (select (r->>'sourceId')::uuid id from requirements where r->>'kind'='attendance')
  select jsonb_build_object(
    'template',to_jsonb(t),
    'account',coalesce(
      (select jsonb_build_object('id',a.id,'active',a.active,'epoch',a.session_epoch) from public.admin_accounts a where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc'),
      (select jsonb_build_object('id',a.id,'active',a.active,'epoch',a.session_epoch) from public.admin_primary_accounts a where 'primary:'||a.id::text=p_actor and a.council_id='fte-ssc')),
    'grants',(select coalesce(jsonb_agg(to_jsonb(g) order by g.action,g.id),'[]') from public.clearance_effective_grants(p_actor,c.term_id) g),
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

-- Keep the evidence projection from 20261130000401_remove_college.sql.
create or replace function public.clearance_read_scoped_source(
  p_case uuid, p_actor text, p_term text, p_requirement text, p_source uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  c public.clearance_cases; t public.clearance_template_versions;
  plan jsonb; requirement jsonb; binding jsonb; payload jsonb; result jsonb;
  event_data jsonb; payable_data jsonb; selected_rows jsonb;
  records jsonb; registrations jsonb; excuses jsonb; devices bigint;
  target text; kind text; row_count bigint;
begin
  select * into c from public.clearance_cases where id=p_case;
  if not found or c.term_id is distinct from p_term
    or not public.clearance_account_session_can_access(p_actor,p_term)
  then raise exception 'Clearance access is required.'; end if;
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
          'studentId',s->'studentId','program',s->'program',
          'year',s->'year','section',s->'section') order by n),'[]'::jsonb)
          from jsonb_array_elements(e.data->'roster') with ordinality x(s,n)),
        'sessions',(select coalesce(jsonb_agg(jsonb_build_object(
          'id',s->'id','title',s->'title','opensAt',s->'opensAt','closesAt',s->'closesAt') order by n),'[]'::jsonb)
          from jsonb_array_elements(e.data->'sessions') with ordinality x(s,n))) ||
        case when e.data ? 'requiredAttendees' then jsonb_build_object('requiredAttendees',
          jsonb_build_object('mode',e.data#>'{requiredAttendees,mode}',
            'program',e.data#>'{requiredAttendees,program}',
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
      or (field.key=any(array['program','year','section','fields','sessionIds'])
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


create or replace function public.clearance_recover_request(
  p_case uuid, p_actor text, p_request text, p_digest text, p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c public.clearance_cases; receipt public.clearance_case_audit;
  result jsonb; matches jsonb;
begin
  lock table public.admin_accounts, public.admin_primary_accounts, public.clearance_access_grants in share mode;
  if p_request is null or length(p_request) not between 1 and 128
     or p_request ~ '[[:cntrl:]]'
     or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
     or p_expected_version is null or p_expected_version<0
     or p_expected_version>=9007199254740991 then
    raise exception 'Invalid clearance recovery request.';
  end if;
  -- Same order as commit: account/grant locks, then case row. This prevents a
  -- known in-flight commit from being read midway through case+audit persistence.
  -- A not_found result still cannot fence a request that has not reached this lock.
  select * into c from public.clearance_cases where id=p_case for update;
  if not found or not public.clearance_account_session_can_access(p_actor,c.term_id) then raise exception 'Clearance access is required.'; end if;
  result := jsonb_build_object('caseId',c.id,'actor',p_actor,'requestId',p_request,
    'commandDigest',p_digest,'observedVersion',c.version,'status','unknown');
  if c.version<p_expected_version
     or c.state->'version' is distinct from to_jsonb(c.version)
     or jsonb_typeof(c.state->'audit') is distinct from 'array' then return result; end if;
  if jsonb_array_length(c.state->'audit')<>c.version then return result; end if;
  -- An absent target is conclusive only within a complete, ordered and mutually
  -- consistent ledger. Validate every history entry, not just the target receipt.
  if (select count(*) from public.clearance_case_audit where case_id=p_case)<>c.version
     or exists (
       select 1 from jsonb_array_elements(c.state->'audit') with ordinality h(entry,position)
       left join public.clearance_case_audit a on a.case_id=p_case and a.version=h.position
       where a.case_id is null or jsonb_typeof(h.entry) is distinct from 'object'
         or h.entry->'version' is distinct from to_jsonb(h.position)
         or h.entry is distinct from a.detail
         or jsonb_typeof(h.entry->'requestId') is distinct from 'string'
         or h.entry->>'requestId' is distinct from a.request_id
         or jsonb_typeof(h.entry->'actor') is distinct from 'string'
         or h.entry->>'actor' is distinct from a.actor
         or jsonb_typeof(h.entry->'action') is distinct from 'string'
         or h.entry->>'action' is distinct from a.action
         or jsonb_typeof(h.entry->'targetId') is distinct from 'string'
         or h.entry->>'targetId' is distinct from a.target_id
         or jsonb_typeof(h.entry->'reason') is distinct from 'string'
         or h.entry->>'reason' is distinct from a.reason
     ) then return result; end if;
  select coalesce(jsonb_agg(e),'[]'::jsonb) into matches
    from jsonb_array_elements(c.state->'audit') e where e->>'requestId'=p_request;
  select * into receipt from public.clearance_case_audit
    where case_id=p_case and request_id=p_request;
  if not found then
    -- Inconsistent or pruned history is not evidence of absence.
    if jsonb_array_length(matches)<>0 then return result; end if;
    return result || jsonb_build_object('status','not_found');
  end if;
  -- Never identify another actor's command or return its details. Legacy records
  -- lack a full-command digest and therefore cannot be positively reconciled.
  if receipt.actor is distinct from p_actor
     or receipt.version is distinct from p_expected_version+1
     or receipt.version>c.version
     or jsonb_typeof(receipt.detail) is distinct from 'object'
     or jsonb_typeof(receipt.detail->'commandDigest') is distinct from 'string'
     or receipt.detail->>'commandDigest' is distinct from p_digest
     or receipt.detail->>'actor' is distinct from p_actor
     or receipt.detail->>'requestId' is distinct from p_request
     or receipt.detail->'version' is distinct from to_jsonb(receipt.version)
     or jsonb_array_length(matches)<>1
     or matches->0 is distinct from receipt.detail then return result; end if;
  return result || jsonb_build_object('status','committed','version',receipt.version);
end $$;

create or replace function public.clearance_fence_case(p_case uuid,p_actor text)
returns public.clearance_cases language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases;
begin
  lock table public.admin_accounts, public.admin_primary_accounts, public.clearance_access_grants in share mode;
  select * into c from public.clearance_cases where id=p_case for update;
  if not found or not public.clearance_account_session_can_access(p_actor,c.term_id)
    then raise exception 'Clearance access is required.'; end if;
  return c;
end $$;

create or replace function public.clearance_prepare_request(p_case uuid,p_actor text,p_request text,p_digest text,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; observation jsonb;
begin
  observation:=public.clearance_recover_request(p_case,p_actor,p_request,p_digest,p_expected_version);
  select * into strict c from public.clearance_cases where id=p_case for update;
  if not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where active
    and action in ('sign_all','verify_manual','override','revoke')) then
    raise exception 'Clearance mutation permission is required.';
  end if;
  -- Neither repeated admission nor receipt absence authorizes dispatch again.
  if exists(select 1 from public.clearance_request_fences where case_id=p_case and
     (status='pending' or request_id=p_request)) then
    return jsonb_build_object('caseId',p_case,'status','blocked','automaticRetryAllowed',false);
  end if;
  if observation->>'status' is distinct from 'not_found' or c.version is distinct from p_expected_version then
    return jsonb_build_object('caseId',p_case,'status','blocked','automaticRetryAllowed',false);
  end if;
  insert into public.clearance_request_fences(case_id,request_id,actor,command_digest,scope_digest,expected_version)
    values(p_case,p_request,p_actor,p_digest,public.clearance_case_scope_digest(c),p_expected_version);
  return jsonb_build_object('caseId',p_case,'requestId',p_request,'status','admitted','automaticRetryAllowed',false);
end $$;

create or replace function public.clearance_signer_name(p_actor text,p_term text)
returns text language sql stable security definer set search_path='' as $$
  with profile as (
    select btrim(o.name,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') as name
    from public.admin_accounts a join public.officers o
      on o.id=a.officer_id and o.term_id=p_term and o.council_id=a.council_id
    where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
    union all
    select p.username from public.admin_primary_accounts p
    where 'primary:'||p.id::text=p_actor and p.council_id='fte-ssc' and p.active
  )
  select coalesce((select name from profile where length(name) between 1 and 200
    and name !~ '[[:cntrl:]]'
    and name !~ U&'[\0001-\001F\007F-\009F\00AD\0600-\0605\061C\06DD\070F\0890-\0891\08E2\180E\200B-\200F\202A-\202E\2060-\2064\2066-\206F\FEFF\FFF9-\FFFB\+0110BD\+0110CD\+013430-\+01343F\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0001\+0E0020-\+0E007F]'),
    'Clearance officer');
$$;
revoke all on function public.clearance_signer_name(text,text)
  from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

create or replace function public.clearance_read_atomic_case(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; definition jsonb; tokens jsonb; grants jsonb;
begin
  tokens:=public.clearance_source_tokens(p_case,p_actor);
  select * into strict c from public.clearance_cases where id=p_case;
  select t.definition into strict definition from public.clearance_template_versions t
    where template_id=c.template_id and term_id=c.term_id and revision=c.template_revision;
  select coalesce(jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id),'[]'::jsonb)
    into grants from public.clearance_effective_grants(p_actor,c.term_id) g where ((public.clearance_payment_policy_context(c.term_id))->>'mode'<>'all_payables' or g.action not in ('override','verify_manual'));
  if c.state->'version' is distinct from to_jsonb(c.version)
    or c.state->'scope' is distinct from jsonb_build_object('templateId',c.template_id,'templateRevision',c.template_revision,'termId',c.term_id,'studentId',c.student_id)
  then raise exception 'Clearance state needs review.'; end if;
  return jsonb_build_object('caseId',c.id,'record',c.state,'template',definition,'grants',grants,
    'signerName',public.clearance_signer_name(p_actor,c.term_id))||tokens;
end $$;

create or replace function public.clearance_commit_case_unfenced(p_case uuid,p_actor text,p_expected_version bigint,p_expected_source text,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fingerprint text; c public.clearance_cases; entry jsonb; action_name text; role_name text; expected_scope jsonb; previous_audit jsonb;
  signer_name text; other_signoffs jsonb;
begin
  -- Source/grant/template locks precede case row lock consistently.
  fingerprint:=public.clearance_source_fingerprint(p_case,p_actor);
  if fingerprint is distinct from p_expected_source then raise exception 'Clearance sources changed. Reload and review.'; end if;
  select * into strict c from public.clearance_cases where id=p_case for update;
  if c.version is distinct from p_expected_version then raise exception 'Clearance changed. Reload and review.'; end if;
  expected_scope:=jsonb_build_object('templateId',c.template_id,'templateRevision',c.template_revision,'termId',c.term_id,'studentId',c.student_id);
  if jsonb_typeof(p_state) is distinct from 'object' or p_state->'scope' is distinct from expected_scope or
     p_state->'version' is distinct from to_jsonb(c.version+1) or
     jsonb_typeof(p_state->'overrides') is distinct from 'array' or
     jsonb_typeof(p_state->'signoffs') is distinct from 'array' or
     jsonb_typeof(p_state->'audit') is distinct from 'array' then raise exception 'Invalid clearance transition.'; end if;
  previous_audit:=c.state->'audit';
  if jsonb_typeof(previous_audit) is distinct from 'array' or jsonb_array_length(p_state->'audit')<>jsonb_array_length(previous_audit)+1 then raise exception 'Invalid audit history.'; end if;
  if ((p_state->'audit') - (jsonb_array_length(p_state->'audit')-1)) is distinct from previous_audit then raise exception 'Audit history cannot change.'; end if;
  entry:=p_state->'audit'->-1;
  action_name:=entry->>'action'; role_name:=entry->>'targetId';
  if entry->>'actor' is distinct from p_actor or entry->'version' is distinct from to_jsonb(c.version+1) or
    length(coalesce(entry->>'requestId','')) not between 1 and 128 or
    length(coalesce(role_name,'')) not between 1 and 200 then raise exception 'Invalid audit identity.'; end if;
  if action_name='sign' then
    if entry->>'reason' is distinct from 'Student identity and requirements reviewed.'
      or not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where active and action='sign_all')
      or not exists(select 1 from public.clearance_template_versions t
        where t.template_id=c.template_id and t.revision=c.template_revision and t.term_id=c.term_id
          and t.definition->'signoffRoles' @> jsonb_build_array(role_name))
    then raise exception 'Signing permission is required.'; end if;
    signer_name:=public.clearance_signer_name(p_actor,c.term_id);
    select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into other_signoffs
      from jsonb_array_elements(c.state->'signoffs') with ordinality
      where value->>'role' is distinct from role_name;
    if entry->'signerName' is distinct from to_jsonb(signer_name)
      or jsonb_typeof(entry->'evaluationToken') is distinct from 'string'
      or p_state->'signoffs' is distinct from (other_signoffs||jsonb_build_array(expected_scope||jsonb_build_object(
        'role',role_name,'actor',p_actor,'signerName',signer_name,'evaluationToken',entry->'evaluationToken')))
    then raise exception 'Invalid sign-off attribution.'; end if;
  elsif action_name='revoke' then
    if not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where active and action='revoke')
      and not exists(select 1 from jsonb_array_elements(c.state->'signoffs') s
        where s->>'role'=role_name and s->>'actor'=p_actor)
    then raise exception 'Revocation permission is required.'; end if;
  elsif action_name in ('verify_manual','remove_manual_verification') then
    if not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where active and action='verify_manual') then raise exception 'Manual verification permission is required.'; end if;
  elsif action_name in ('waive','hold','remove_override') then
    if not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where active and action='override') then raise exception 'Override permission is required.'; end if;
  else raise exception 'Invalid clearance action.';
  end if;
  update public.clearance_cases set state=p_state,version=c.version+1,updated_at=clock_timestamp() where id=p_case;
  insert into public.clearance_case_audit(case_id,version,request_id,actor,action,target_id,reason,detail)
    values(p_case,c.version+1,entry->>'requestId',p_actor,action_name,role_name,coalesce(entry->>'reason',''),entry);
  return jsonb_build_object('caseId',p_case,'version',c.version+1);
end $$;

create or replace function public.clearance_roster_snapshot(p_actor text,p_term text,p_ids jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare version bigint; item jsonb;
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  if jsonb_typeof(p_ids) is distinct from 'array' or jsonb_array_length(p_ids) not between 1 and 5000 then raise exception 'Invalid roster IDs'; end if;
  for item in select value from jsonb_array_elements(p_ids) loop
    if jsonb_typeof(item) is distinct from 'string' or (item #>> '{}') !~ '^[A-Z0-9][A-Z0-9-]{0,39}$' then raise exception 'Invalid roster IDs'; end if;
  end loop;
  -- All writers take this same lock before identities/memberships, providing one snapshot.
  select revision into strict version from public.clearance_roster_revision where singleton for share;
  return jsonb_build_object('revision',version,
    'identities',coalesce((select jsonb_agg(jsonb_build_object('studentId',student_id,'name',display_name) order by student_id) from public.clearance_roster_identities i
      where i.student_id in(select jsonb_array_elements_text(p_ids))
        and exists(select 1 from public.clearance_roster_memberships m where m.term_id=p_term and m.student_id=i.student_id)),'[]'::jsonb),
    'memberships',coalesce((select jsonb_agg(jsonb_build_object('termId',term_id,'studentId',student_id) order by student_id) from public.clearance_roster_memberships where term_id=p_term),'[]'::jsonb));
end $$;

create or replace function public.clearance_apply_roster_plan(p_actor text,p_term text,p_request text,p_plan uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare version bigint; draft public.clearance_roster_plans; receipt public.clearance_roster_import_receipts;
  doc jsonb; plan jsonb; source jsonb; row_data jsonb; proof jsonb; expected jsonb;
  id text; name text; old_name text; member boolean; n integer; ordinal integer;
  resolve_unscoped boolean; unscoped boolean; proposed_ids jsonb:='[]'::jsonb;
  new_ids jsonb:='[]'::jsonb; new_members jsonb:='[]'::jsonb; seen text[]:='{}';
begin
  perform public.clearance_assert_roster_import_access(p_actor,p_term);
  if p_request is null or length(p_request) not between 1 and 128 or p_request<>btrim(p_request) or p_request ~ '[[:cntrl:]]'
    or p_plan is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'Invalid roster request'; end if;
  -- Global lock serializes cross-term identity creation as well as target memberships.
  select revision into strict version from public.clearance_roster_revision where singleton for update;
  select * into receipt from public.clearance_roster_import_receipts where actor=p_actor and term_id=p_term and request_id=p_request;
  if found then
    if receipt.plan_id is distinct from p_plan or receipt.payload_digest is distinct from p_digest then raise exception 'Roster request conflict'; end if;
    return jsonb_build_object('status','applied','requestId',p_request,'planId',p_plan,'digest',p_digest,'revision',receipt.revision,'insertedIdentities',receipt.inserted_identities,'insertedMemberships',receipt.inserted_memberships,'historicalReceipt',true);
  end if;
  if exists(select 1 from public.clearance_roster_import_receipts where plan_id=p_plan) then raise exception 'Roster plan already consumed'; end if;
  select d.* into draft from public.clearance_roster_plans d where d.id=p_plan and d.actor=p_actor and d.term_id=p_term for update;
  if not found or draft.expires_at<=now() or draft.payload_digest<>p_digest
    or encode(sha256(convert_to(draft.payload_text,'UTF8')),'hex')<>p_digest then raise exception 'Roster draft unavailable'; end if;
  doc:=draft.payload_text::jsonb; plan:=doc->'plan'; source:=doc->'sourceAudit';
  if doc->>'mode' is distinct from 'draft_only' or doc->>'actor' is distinct from p_actor or doc->>'termId' is distinct from p_term
    or plan->>'actor' is distinct from p_actor or plan->>'termId' is distinct from p_term
    or jsonb_typeof(plan->'expectedRevision') is distinct from 'number' or plan->'expectedRevision'<>to_jsonb(version)
    or version>=9007199254740991 or plan->>'sourceDigest' is null or plan->>'sourceDigest' !~ '^[a-f0-9]{64}$' or plan->>'sourceDigest' is distinct from source->>'sourceDigest'
    or jsonb_typeof(plan->'retainedRows') is distinct from 'array'
    or jsonb_typeof(plan->'attestations') is distinct from 'array'
    or jsonb_typeof(plan->'preconditions') is distinct from 'array'
    or jsonb_typeof(plan->'identities') is distinct from 'array'
    or jsonb_typeof(plan->'memberships') is distinct from 'array'
    or jsonb_typeof(source->'retainedRows') is distinct from 'array'
  then raise exception 'Roster plan changed or stale'; end if;
  if plan ? 'resolveUnscopedIdentities' and plan->'resolveUnscopedIdentities' is distinct from 'true'::jsonb
  then raise exception 'Invalid roster plan'; end if;
  resolve_unscoped:=plan->'resolveUnscopedIdentities' is not distinct from 'true'::jsonb;
  n:=jsonb_array_length(plan->'retainedRows');
  if n not between 1 and 5000 or jsonb_array_length(plan->'attestations')<>n or jsonb_array_length(plan->'preconditions')<>n
    or (select jsonb_agg(value->'input' order by ordinality) from jsonb_array_elements(source->'retainedRows') with ordinality) is distinct from plan->'retainedRows'
  then raise exception 'Roster plan evidence incomplete'; end if;
  for ordinal in 0..n-1 loop
    row_data:=plan->'retainedRows'->ordinal; proof:=plan->'attestations'->ordinal; expected:=plan->'preconditions'->ordinal;
    id:=btrim(row_data->>'studentId',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'); name:=btrim(row_data->>'name',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
    if id !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,39}$' then raise exception 'Invalid roster ID'; end if;
    id:=upper(id);
    if jsonb_typeof(row_data->'studentId') is distinct from 'string'
      or id=any(seen) or jsonb_typeof(row_data->'name') is distinct from 'string' or length(name) not between 1 and 160 or name ~ '[[:cntrl:]]'
      or proof->'row' is distinct from to_jsonb(ordinal+1) or proof->>'studentId' is distinct from id
      or jsonb_typeof(proof->'evidenceReference') is distinct from 'string' or length(btrim(proof->>'evidenceReference')) not between 1 and 200
      or expected->>'studentId' is distinct from id or jsonb_typeof(expected->'member') is distinct from 'boolean'
    then raise exception 'Unresolved roster identity'; end if;
    seen:=array_append(seen,id);
    unscoped:=resolve_unscoped and expected->'member'='false'::jsonb and expected->'identity'='null'::jsonb;
    if unscoped then proposed_ids:=proposed_ids||jsonb_build_array(jsonb_build_object('studentId',id,'name',name)); end if;
    select display_name into old_name from public.clearance_roster_identities where student_id=id;
    if found then
      if (not unscoped and expected->'identity' is distinct from jsonb_build_object('studentId',id,'name',old_name))
        or lower(regexp_replace(btrim(normalize(name,NFKC),U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'[[:space:]]+',' ','g'))<>lower(regexp_replace(btrim(normalize(old_name,NFKC),U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'[[:space:]]+',' ','g'))
      then raise exception 'Roster identity changed'; end if;
    else
      if expected->'identity' is distinct from 'null'::jsonb then raise exception 'Roster identity changed'; end if;
      new_ids:=new_ids||jsonb_build_array(jsonb_build_object('studentId',id,'name',name));
    end if;
    select exists(select 1 from public.clearance_roster_memberships where term_id=p_term and student_id=id) into member;
    if expected->'member' is distinct from to_jsonb(member) then raise exception 'Roster membership changed'; end if;
    if not member then new_members:=new_members||jsonb_build_array(jsonb_build_object('termId',p_term,'studentId',id)); end if;
  end loop;
  -- Recompute all actions from current locked state; never trust arbitrary supplied inserts.
  if plan->'identities' is distinct from (case when resolve_unscoped then proposed_ids else new_ids end) or plan->'memberships' is distinct from new_members then raise exception 'Roster actions changed'; end if;
  insert into public.clearance_roster_identities(student_id,display_name) select value->>'studentId',value->>'name' from jsonb_array_elements(new_ids);
  insert into public.clearance_roster_memberships(term_id,student_id) select p_term,value->>'studentId' from jsonb_array_elements(new_members);
  update public.clearance_roster_revision set revision=version+1 where singleton;
  insert into public.clearance_roster_import_receipts(actor,term_id,request_id,plan_id,payload_digest,revision,inserted_identities,inserted_memberships)
    values(p_actor,p_term,p_request,p_plan,p_digest,version+1,jsonb_array_length(new_ids),jsonb_array_length(new_members));
  insert into public.clearance_roster_import_audit(plan_id,actor,term_id,request_id,payload_digest,revision,source_audit,attestations,inserted_identities,inserted_memberships)
    values(p_plan,p_actor,p_term,p_request,p_digest,version+1,source,plan->'attestations',new_ids,new_members);
  return jsonb_build_object('status','applied','requestId',p_request,'planId',p_plan,'digest',p_digest,'revision',version+1,'insertedIdentities',jsonb_array_length(new_ids),'insertedMemberships',jsonb_array_length(new_members),'historicalReceipt',true);
end $$;

create or replace function public.clearance_resolution_case(p_case uuid,p_actor text)
returns public.clearance_cases language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases;
begin
  c:=public.clearance_fence_case(p_case,p_actor);
  if not exists(select 1 from public.clearance_effective_grants(p_actor,c.term_id) where action='resolve_request')
  then raise exception 'Clearance request resolution permission is required.'; end if;
  if c.state->'version' is distinct from to_jsonb(c.version)
    or jsonb_typeof(c.state->'audit') is distinct from 'array' then
    raise exception 'Clearance history must be reconciled before request resolution.';
  end if;
  if jsonb_array_length(c.state->'audit')<>c.version
    or (select count(*) from public.clearance_case_audit where case_id=p_case)<>c.version
    or exists(select 1 from jsonb_array_elements(c.state->'audit') with ordinality h(entry,position)
      left join public.clearance_case_audit a on a.case_id=p_case and a.version=h.position
      where a.case_id is null or jsonb_typeof(h.entry) is distinct from 'object'
        or h.entry is distinct from a.detail or h.entry->'version' is distinct from to_jsonb(h.position)
        or h.entry->>'requestId' is distinct from a.request_id
        or h.entry->>'actor' is distinct from a.actor or h.entry->>'action' is distinct from a.action
        or h.entry->>'targetId' is distinct from a.target_id or h.entry->>'reason' is distinct from a.reason) then
    raise exception 'Clearance history must be reconciled before request resolution.';
  end if;
  if exists(select 1 from public.clearance_request_fences f
    left join public.clearance_case_audit a on a.case_id=f.case_id and a.request_id=f.request_id
    left join public.clearance_request_resolutions r on r.case_id=f.case_id and r.request_id=f.request_id
    where f.case_id=p_case and (
      f.scope_digest is distinct from public.clearance_case_scope_digest(c)
      or (f.status='pending' and (f.expected_version<>c.version or a.case_id is not null or r.case_id is not null))
      or (f.status='committed' and (a.case_id is null or a.actor is distinct from f.actor
        or a.version is distinct from f.committed_version or a.version>c.version
        or a.detail->>'commandDigest' is distinct from f.command_digest or r.case_id is not null))
      or (f.status='cancelled' and (a.case_id is not null or r.case_id is null
        or r.original_actor is distinct from f.actor or r.expected_version is distinct from f.expected_version
        or f.expected_version>c.version)))) then
    raise exception 'Clearance request history must be reconciled before request resolution.';
  end if;
  return c;
end $$;

create or replace function public.clearance_assert_operator_acl() returns boolean
language plpgsql security invoker set search_path='' as $$
declare execution_role oid; login_role oid; allowed oid[]; who name; r record;
begin
 select oid into execution_role from pg_catalog.pg_roles where rolname='fte_clearance_operator';
 select oid into login_role from pg_catalog.pg_roles where rolname=session_user;
 if current_user<>'fte_clearance_operator' or execution_role is null or login_role is null or login_role=execution_role then
   raise exception 'Clearance operator access configuration unavailable.';
 end if;
 for r in select * from pg_catalog.pg_roles where oid in(execution_role,login_role) loop
   if r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls or r.rolinherit
      or (r.oid=execution_role and r.rolcanlogin) or (r.oid=login_role and not r.rolcanlogin) then
     raise exception 'Clearance operator access configuration unavailable.';
   end if;
 end loop;
 if exists(select 1 from pg_catalog.pg_auth_members where member=execution_role)
    or (select count(*) from pg_catalog.pg_auth_members where member=login_role)<>1
    or not exists(select 1 from pg_catalog.pg_auth_members where member=login_role and roleid=execution_role and not admin_option
      and coalesce((to_jsonb(pg_auth_members)->>'inherit_option')::boolean,false)=false
      and coalesce((to_jsonb(pg_auth_members)->>'set_option')::boolean,true)=true) then
   raise exception 'Clearance operator access configuration unavailable.';
 end if;
 if exists(select 1 from pg_catalog.pg_shdepend where refclassid='pg_catalog.pg_authid'::regclass and refobjid in(execution_role,login_role) and deptype='o') then
   raise exception 'Clearance operator access configuration unavailable.';
 end if;
 allowed:=array[
 'public.clearance_assert_operator_acl()'::regprocedure::oid,
 'public.clearance_configuration_lock(text,text,text)'::regprocedure::oid,
 'public.clearance_configuration_save(text,text,text,bigint,jsonb,text)'::regprocedure::oid,
 'public.clearance_initialization_plan(text,text,text)'::regprocedure::oid,
 'public.clearance_initialize(text,text,text,text,jsonb,boolean)'::regprocedure::oid,
 'public.clearance_recover_initialization(text,text,text,text)'::regprocedure::oid,
 'public.clearance_stage_roster_plan(text,text,text,text,text)'::regprocedure::oid,
 'public.clearance_recover_roster_plan(text,text,text)'::regprocedure::oid,
 'public.clearance_apply_roster_plan(text,text,text,uuid,text)'::regprocedure::oid,
 'public.clearance_recover_roster_import(text,text,text,uuid,text)'::regprocedure::oid,
 'public.clearance_roster_journal(text,text,bigint,text,jsonb)'::regprocedure::oid,
 'public.clearance_roster_snapshot(text,text,jsonb)'::regprocedure::oid,
 'public.clearance_operator_context(text,text,text)'::regprocedure::oid,
 'public.clearance_roster_setup_stage(text,text,bigint,uuid,text,text)'::regprocedure::oid,
 'public.clearance_roster_setup_read(text,text,bigint,uuid,text)'::regprocedure::oid];
 if exists(select 1 from pg_catalog.pg_proc where oid=any(allowed) and (proowner in(execution_role,login_role)
   or (proname='clearance_assert_operator_acl' and (prosecdef or proconfig is distinct from array['search_path=""']))
   or (proname<>'clearance_assert_operator_acl' and (not prosecdef or proconfig is distinct from array['search_path=""'])))) then
   raise exception 'Clearance operator access configuration unavailable.';
 end if;
 foreach who in array array[current_user,session_user] loop
   if pg_catalog.has_database_privilege(who,current_database(),'CREATE')
     or pg_catalog.has_database_privilege(who,current_database(),'CONNECT WITH GRANT OPTION')
     or pg_catalog.has_schema_privilege(who,'public','USAGE WITH GRANT OPTION') then
     raise exception 'Clearance operator access configuration unavailable.';
   end if;
   if exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
       where n.nspname in('pg_catalog','information_schema') and c.relkind in('r','p','v','m','f')
       and case when c.relkind in('r','p','v','m','f') then case when c.oid='pg_catalog.pg_settings'::regclass then
         (pg_catalog.has_table_privilege(who,c.oid,'INSERT,DELETE,TRUNCATE,REFERENCES,TRIGGER') or pg_catalog.has_any_column_privilege(who,c.oid,'INSERT,REFERENCES'))
       else (pg_catalog.has_table_privilege(who,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or pg_catalog.has_any_column_privilege(who,c.oid,'INSERT,UPDATE,REFERENCES')) end else false end)
     or exists(select 1 from pg_catalog.pg_class c where c.oid in('pg_catalog.pg_authid'::regclass,'pg_catalog.pg_shadow'::regclass,'pg_catalog.pg_largeobject'::regclass,'pg_catalog.pg_user_mapping'::regclass)
       and (pg_catalog.has_table_privilege(who,c.oid,'SELECT') or pg_catalog.has_any_column_privilege(who,c.oid,'SELECT')))
     or pg_catalog.has_column_privilege(who,'pg_catalog.pg_subscription','subconninfo','SELECT')
     or exists(select 1 from pg_catalog.pg_namespace n where n.nspname !~ '^pg_' and n.nspname<>'information_schema'
       and pg_catalog.has_schema_privilege(who,n.oid,'CREATE'))
     or exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and pg_catalog.has_schema_privilege(who,n.oid,'USAGE')
       and c.relkind in('r','p','v','m','f')
       and case when c.relkind in('r','p','v','m','f') then (pg_catalog.has_table_privilege(who,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or pg_catalog.has_any_column_privilege(who,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) else false end)
     or exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and c.relkind='S'
       and case when c.relkind='S' then pg_catalog.has_sequence_privilege(who,c.oid,'USAGE,SELECT,UPDATE') else false end)
     or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname='pg_catalog' and p.proacl is not null and pg_catalog.has_function_privilege(who,p.oid,'EXECUTE'))
     or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and pg_catalog.has_schema_privilege(who,n.oid,'USAGE')
       and not(p.oid=any(allowed))
       and pg_catalog.has_function_privilege(who,p.oid,'EXECUTE')) then
     raise exception 'Clearance operator access configuration unavailable.';
   end if;
 end loop;
 if exists(select 1 from unnest(allowed) a where not pg_catalog.has_function_privilege(current_user,a,'EXECUTE')
    or pg_catalog.has_function_privilege(current_user,a,'EXECUTE WITH GRANT OPTION')
    or pg_catalog.has_function_privilege(session_user,a,'EXECUTE WITH GRANT OPTION')) then
   raise exception 'Clearance operator access configuration unavailable.';
 end if;
 return true;
end $$;

drop function if exists public.clearance_office_administration(text,text,text,text,jsonb);

commit;
