-- Owner-selected term policy. No policy rows, grants, payables, students or
-- approvals are seeded. Existing terms without a policy retain legacy behavior.
begin;
create table public.clearance_term_policies (
 council_id text not null check(council_id='fte-ssc'),
 term_id text primary key references public.academic_terms(id),
 mode text not null check(mode='all_payables'),
 revision bigint not null check(revision between 1 and 9007199254740991),
 authority_reference text not null check(length(btrim(authority_reference)) between 1 and 500),
 created_at timestamptz not null default now()
);
create table public.clearance_payment_policy_approvals (
 term_id text not null references public.academic_terms(id),
 template_id text not null,
 template_revision bigint not null check(template_revision between 1 and 9007199254740991),
 policy_revision bigint not null check(policy_revision between 1 and 9007199254740991),
 catalog_digest text not null check(catalog_digest ~ '^[a-f0-9]{64}$'),
 template_digest text not null check(template_digest ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 primary key(term_id,template_id,template_revision)
);
alter table public.clearance_term_policies enable row level security;
alter table public.clearance_payment_policy_approvals enable row level security;
revoke all on public.clearance_term_policies,public.clearance_payment_policy_approvals from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;
create trigger clearance_payment_policy_proof_immutable before update or delete on public.clearance_payment_policy_approvals
 for each row execute function public.clearance_configuration_immutable();

-- Existing source-table SHARE locks are retained. Read payable rows normally:
-- waiting for a payable row lock while holding SHARE could deadlock an existing
-- SELECT FOR UPDATE -> UPDATE writer. The policy relation lock also covers an
-- absent policy row, so owner activation cannot race a legacy transaction.
create function public.clearance_payment_policy_context(p_term text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare policy public.clearance_term_policies; p record; mapped boolean; reason text;
 sources jsonb:='[]'; blockers jsonb:='[]'; source_count integer:=0; blocker_count integer:=0;
begin
 lock table public.council_payables,public.clearance_term_policies,public.academic_terms,public.councils in share mode;
 select * into policy from public.clearance_term_policies where term_id=p_term;
 if not found then return jsonb_build_object('mode','legacy','revision',null,'coverageComplete',true,'approvalSupported',true,
  'sourceCount',0,'blockerCount',0,'blockers','[]'::jsonb,'sourceDigest',null,'sources','[]'::jsonb); end if;
 if not exists(select 1 from public.academic_terms where id=p_term and council_id=policy.council_id) then raise exception 'Term policy requires owner review'; end if;
 if (select count(*) from public.council_payables)>1000 then
  return jsonb_build_object('mode','all_payables','revision',policy.revision,'coverageComplete',false,'approvalSupported',false,
   'sourceCount',0,'blockerCount',1,'blockers',jsonb_build_array(jsonb_build_object('payableId',null,'reason','catalog_too_large')),
   'sourceDigest',null,'sources','[]'::jsonb);
 end if;
 for p in select id,version,config from public.council_payables order by id loop
  reason:=null;
  mapped:=jsonb_typeof(p.config->'councilId')='string' and jsonb_typeof(p.config->'termId')='string'
   and exists(select 1 from public.councils c join public.academic_terms t on t.council_id=c.id
    where c.id=p.config->>'councilId' and t.id=p.config->>'termId');
  -- Exclude another council/term only after its exact canonical pairing resolves.
  if mapped and (p.config->>'councilId'<>policy.council_id or p.config->>'termId'<>p_term) then continue; end if;
  if mapped is distinct from true then reason:='unclassified';
  elsif jsonb_typeof(p.config) is distinct from 'object' or p.config->>'id' is distinct from p.id::text
   or p.version<1 or p.config->'version' is distinct from to_jsonb(p.version)
   or jsonb_typeof(p.config->'title') is distinct from 'string' or length(p.config->>'title') not between 1 and 200
   or p.config->>'title'<>btrim(p.config->>'title') or p.config->>'title' ~ '[[:cntrl:]]' then reason:='invalid_source';
  elsif p.config->>'pricing' is distinct from 'fixed' then reason:='unsupported_pricing';
  elsif jsonb_typeof(p.config->'priceCents') is distinct from 'number' then reason:='invalid_amount';
  elsif p.config->>'priceCents' !~ '^[1-9][0-9]{0,8}$' then reason:='invalid_amount';
  elsif (p.config->>'priceCents')::bigint>100000000 then reason:='invalid_amount';
  end if;
  if reason is not null then
   blocker_count:=blocker_count+1;
   if jsonb_array_length(blockers)<100 then blockers:=blockers||jsonb_build_array(jsonb_build_object('payableId',p.id,'reason',reason)); end if;
  else
   source_count:=source_count+1;
   if source_count<=100 then sources:=sources||jsonb_build_array(jsonb_build_object('id',p.id,'label',p.config->>'title','version',p.version,'chargeCents',(p.config->>'priceCents')::bigint)); end if;
  end if;
 end loop;
 return jsonb_build_object('mode','all_payables','revision',policy.revision,'coverageComplete',blocker_count=0,
  'approvalSupported',blocker_count=0 and source_count between 1 and 50,'sourceCount',source_count,'blockerCount',blocker_count,'blockers',blockers,
  'sourceDigest',case when blocker_count=0 and source_count<=100 then encode(sha256(convert_to(sources::text,'UTF8')),'hex') else null end,'sources',sources);
end $$;
revoke all on function public.clearance_payment_policy_context(text) from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

create function public.clearance_assert_payment_policy(p_term text,p_template jsonb,p_require_approval boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $$
declare context jsonb; source jsonb; requirement jsonb; proof public.clearance_payment_policy_approvals; n integer;
begin
 context:=public.clearance_payment_policy_context(p_term);
 if context->>'mode'='legacy' then return null; end if;
 if context->'coverageComplete' is distinct from 'true'::jsonb then raise exception 'Classify all potentially applicable payables before approving clearance'; end if;
 if context->'approvalSupported' is distinct from 'true'::jsonb then raise exception 'Empty or oversized all-payables policies are not supported'; end if;
 n:=(context->>'sourceCount')::integer;
 if p_template->>'termId' is distinct from p_term or jsonb_typeof(p_template->'requirements') is distinct from 'array'
  or jsonb_typeof(p_template#>'{sourcePlan,bindings}') is distinct from 'array' then raise exception 'Review all term payables in a new template revision'; end if;
 if jsonb_array_length(p_template->'requirements')<>n or jsonb_array_length(p_template#>'{sourcePlan,bindings}')<>n
  or (select count(distinct r->>'id') from jsonb_array_elements(p_template->'requirements') r)<>n
  or exists(select 1 from jsonb_array_elements(p_template->'requirements') r where r->>'kind' is distinct from 'payment'
    or nullif(btrim(r->>'id'),'') is null) then raise exception 'All-payables policy requires every exact payment source'; end if;
 for source in select value from jsonb_array_elements(context->'sources') loop
  if (select count(*) from jsonb_array_elements(p_template->'requirements') r where r->>'sourceId'=source->>'id')<>1 then
   raise exception 'All-payables policy requires every exact payment source'; end if;
  select r into strict requirement from jsonb_array_elements(p_template->'requirements') r where r->>'sourceId'=source->>'id';
  if (select count(*) from jsonb_array_elements(p_template#>'{sourcePlan,bindings}') b
   where b->>'kind'='payment' and b->>'requirementId'=requirement->>'id' and b->>'sourceId'=source->>'id'
    and b->'chargeCents'=source->'chargeCents')<>1 then raise exception 'Review changed payable charges in a new template revision'; end if;
 end loop;
 if p_require_approval then
  select * into proof from public.clearance_payment_policy_approvals where term_id=p_term and template_id=p_template->>'id'
   and template_revision=(p_template->>'revision')::bigint;
  if not found or proof.policy_revision<>(context->>'revision')::bigint or proof.catalog_digest is distinct from context->>'sourceDigest'
   or proof.template_digest is distinct from encode(sha256(convert_to(p_template::text,'UTF8')),'hex') then
   raise exception 'Review changed payables and approve a new template revision'; end if;
 end if;
 return context-'sources';
end $$;
revoke all on function public.clearance_assert_payment_policy(text,jsonb,boolean) from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

create function public.clearance_assert_payment_policy_state(p_term text,p_state jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (public.clearance_payment_policy_context(p_term))->>'mode'='legacy' then return; end if;
 if jsonb_typeof(p_state->'overrides') is distinct from 'array' or exists(select 1 from jsonb_array_elements(p_state->'overrides') o
  where o->>'decision' in ('waive','verify_manual')) then raise exception 'All-payables policy requires verified on-system payment evidence'; end if;
end $$;
revoke all on function public.clearance_assert_payment_policy_state(text,jsonb) from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

-- Existing fixed RPC definitions follow. Caller grants and allowlists stay intact.
create function public.clearance_assert_all_payables_paid(p_case uuid,p_actor text)
returns void language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; definition jsonb; context jsonb; source jsonb; receipt record;
 paid numeric; amount numeric; credited numeric; flat_id text; embedded_id text; rows_seen integer;
begin
 select * into strict c from public.clearance_cases where id=p_case;
 context:=public.clearance_payment_policy_context(c.term_id);
 if context->>'mode'='legacy' then return; end if;
 select t.definition into strict definition from public.clearance_template_versions t
  where t.template_id=c.template_id and t.revision=c.template_revision and t.term_id=c.term_id;
 perform public.clearance_assert_payment_policy(c.term_id,definition,true);
 -- The outer commit already holds the source/auth SHARE locks. Retain explicit
 -- receipt-table locking for owner-only verification and future nested callers.
 lock table public.council_payment_submissions in share mode;
 for source in select value from jsonb_array_elements(context->'sources') loop
  paid:=0; rows_seen:=0;
  for receipt in select * from public.council_payment_submissions p where p.payable_id=(source->>'id')::uuid
   and (upper(btrim(p.student_id))=c.student_id or nullif(btrim(p.student_id),'') is null
    or upper(btrim(p.data#>>'{identity,studentId}'))=c.student_id) order by p.id limit 10001 loop
   rows_seen:=rows_seen+1;
   if rows_seen>10000 then raise exception 'Payment evidence requires bounded review'; end if;
   flat_id:=nullif(upper(btrim(receipt.student_id)),'');
   embedded_id:=nullif(upper(btrim(receipt.data#>>'{identity,studentId}')),'');
   if jsonb_typeof(receipt.data) is distinct from 'object'
    or jsonb_typeof(receipt.data->'identity') is distinct from 'object'
    or flat_id is distinct from embedded_id
    or receipt.data->>'id' is distinct from receipt.id::text
    or receipt.data->>'payableId' is distinct from receipt.payable_id::text
    or receipt.data->>'paymentStatus' is distinct from receipt.payment_status
    or receipt.data->'totalCents' is distinct from to_jsonb(receipt.total_cents) then
    raise exception 'Payment identity or receipt fields require review'; end if;
   if embedded_id is null then raise exception 'Unidentified payment evidence requires review'; end if;
   if jsonb_typeof(receipt.data#>'{identity,studentId}') is distinct from 'string'
    or embedded_id !~ '^[A-Z0-9][A-Z0-9-]{0,39}$'
    or receipt.payment_status not in ('pending','verified','rejected','cancelled','refunded')
    or jsonb_typeof(receipt.data->'totalCents') is distinct from 'number'
    or jsonb_typeof(receipt.data->'paidCents') is distinct from 'number' then
    raise exception 'Payment evidence requires review'; end if;
   amount:=(receipt.data->>'totalCents')::numeric; credited:=(receipt.data->>'paidCents')::numeric;
   if amount<0 or amount>9007199254740991 or trunc(amount)<>amount
    or credited<0 or credited>9007199254740991 or trunc(credited)<>credited then raise exception 'Payment amounts require review'; end if;
   if embedded_id<>c.student_id then continue; end if;
   if receipt.payment_status='pending' then raise exception 'Pending payment evidence requires review'; end if;
   if receipt.payment_status='verified' then
    if credited<amount then raise exception 'Verified receipt does not cover its order'; end if;
    paid:=paid+amount;
    if paid>9007199254740991 then raise exception 'Payment total requires review'; end if;
   end if;
  end loop;
  if paid<(source->>'chargeCents')::numeric then raise exception 'All applicable payables must be paid before signing'; end if;
 end loop;
end $$;
revoke all on function public.clearance_assert_all_payables_paid(uuid,text) from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;

create or replace function public.clearance_configuration_lock(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g bigint; document jsonb;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 perform public.clearance_payment_policy_context(p_term);
 if p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) or p_template ~ '[[:cntrl:]]' then raise exception 'Invalid template scope'; end if;
 insert into public.clearance_configuration_heads(template_id,term_id) values(p_template,p_term) on conflict do nothing;
 select generation into strict g from public.clearance_configuration_heads where template_id=p_template and term_id=p_term for update;
 select state into document from public.clearance_configuration_history where template_id=p_template and term_id=p_term and generation=g;
 return jsonb_build_object('generation',g,'state',coalesce(document,'{"versions":[],"approvals":[],"active":null,"audit":[]}'::jsonb));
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

create or replace function public.clearance_initialization_plan(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare generation bigint; document jsonb; approval jsonb; ids jsonb; roster bigint;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 perform public.clearance_payment_policy_context(p_term);
 if p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) then raise exception 'Invalid template'; end if;
 select h.generation,v.state into strict generation,document from public.clearance_configuration_heads h join public.clearance_configuration_history v using(template_id,term_id,generation)
 where h.template_id=p_template and h.term_id=p_term for share of h;
 if jsonb_typeof(document->'approvals') is distinct from 'array' or jsonb_typeof(document->'active') is distinct from 'object' then raise exception 'Published approval required'; end if;
 if (select count(*) from jsonb_array_elements(document->'approvals') a where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest')<>1 then raise exception 'Unique active approval required'; end if;
 select a into strict approval from jsonb_array_elements(document->'approvals') a where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest';
 if approval->'template'->>'id' is distinct from p_template or approval->'template'->>'termId' is distinct from p_term or approval->'template'->'revision' is distinct from approval->'revision'
 or approval->'template'->'sourcePlan'->>'status' is distinct from 'approved' or approval->>'digest' !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(approval->'template'->'sourcePlan'->'reviewedStudentIds') is distinct from 'array' then raise exception 'Invalid active template'; end if;
 select revision into strict roster from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select jsonb_agg(s order by s) into ids from jsonb_array_elements_text(approval->'template'->'sourcePlan'->'reviewedStudentIds') s;
 if ids is null or jsonb_array_length(ids) not between 1 and 1000 or
 (select count(distinct s) from jsonb_array_elements_text(ids) s)<>jsonb_array_length(ids) or
 exists(select 1 from jsonb_array_elements_text(ids) s where not exists(select 1 from public.clearance_roster_identities i join public.clearance_roster_memberships m using(student_id) where i.student_id=s and m.term_id=p_term))
 then raise exception 'Exact reviewed roster required'; end if;
 perform public.clearance_assert_payment_policy(p_term,approval->'template',true);
 return jsonb_build_object('termId',p_term,'templateId',p_template,'generation',generation,'revision',approval->'revision','digest',approval->'digest','rosterRevision',roster,'studentIds',ids,'template',approval->'template');
end $$;

create or replace function public.clearance_read_officer_context(p_actor text,p_term text,p_template text,p_revision bigint,p_operation text,p_case uuid default null,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb; definition jsonb; document jsonb; approval jsonb; roster_revision bigint; result jsonb; payment_policy jsonb;
begin
 claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
 if p_actor is null or p_actor !~ '^officer:[a-f0-9-]{36}$'
   or claims->>'role' is distinct from 'authenticated'
   or claims->>'sub' is distinct from p_actor or claims->>'clearance_subject' is distinct from p_actor
   or jsonb_typeof(claims->'clearance_session_epoch') is distinct from 'string'
   or p_term is null or length(p_term) not between 1 and 200
   or p_template is null or length(p_template) not between 1 and 200
   or p_revision is null or p_revision not between 1 and 9007199254740991
   or p_operation is null or p_operation not in ('inputs','cases','student','grants')
 then raise exception 'Clearance access is required.'; end if;
 lock table public.admin_accounts,public.clearance_access_grants in share mode;
 if not exists(select 1 from public.admin_accounts a where 'officer:'||a.id::text=p_actor
   and a.council_id='fte-ssc' and a.active and a.session_epoch::text=claims->>'clearance_session_epoch')
   or not exists(select 1 from public.clearance_access_grants g where g.subject=p_actor and g.term_id=p_term and g.action='read' and g.active)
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
   return coalesce((select jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id) from public.clearance_access_grants g where g.subject=p_actor and g.term_id=p_term and (payment_policy->>'mode'<>'all_payables' or g.action not in ('override','verify_manual'))),'[]'::jsonb);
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

create or replace function public.clearance_source_tokens(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; t public.clearance_template_versions; tokens jsonb;
  generation bigint; document jsonb; approval jsonb; roster_version bigint; identity_row jsonb; membership_row jsonb; proof jsonb; evidence_proof jsonb; payment_policy jsonb;
begin
  -- Lock order: auth/source tables, configuration tables, roster revision,
  -- roster tables, case. All locks persist to transaction end. Configuration
  -- writers lock auth before heads; roster writers lock auth before revision.
  -- SHARE table locks cover missing rows and privileged direct DML as well.
  perform public.clearance_source_tokens_legacy(p_case,p_actor);
   select * into strict c from public.clearance_cases where id=p_case;
   perform public.clearance_payment_policy_context(c.term_id);
  lock table public.clearance_configuration_heads,public.clearance_configuration_history in share mode;
  select revision into strict roster_version from public.clearance_roster_revision where singleton for share;
  lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
  -- Fresh verified session/epoch/read grant, without configure/import privileges.
  c:=public.clearance_fence_case(p_case,p_actor);
  tokens:=public.clearance_source_tokens_legacy(p_case,p_actor);
  select * into strict t from public.clearance_template_versions where template_id=c.template_id and term_id=c.term_id and revision=c.template_revision;
  select h.generation,v.state into generation,document from public.clearance_configuration_heads h
    join public.clearance_configuration_history v using(template_id,term_id,generation)
    where h.template_id=c.template_id and h.term_id=c.term_id;
  if not found or jsonb_typeof(document->'approvals') is distinct from 'array'
    or document->'active'->'revision' is distinct from to_jsonb(c.template_revision)
    or jsonb_typeof(document->'active'->'digest') is distinct from 'string'
    or document->'active'->>'digest' !~ '^[a-f0-9]{64}$'
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
  if (select count(*) from jsonb_array_elements(document->'approvals') a
      where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest')<>1
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
  select a into strict approval from jsonb_array_elements(document->'approvals') a
    where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest';
  if approval->'template' is distinct from t.definition
    or t.definition->>'id' is distinct from c.template_id
    or t.definition->>'termId' is distinct from c.term_id
    or t.definition->'revision' is distinct from to_jsonb(c.template_revision)
    or t.definition->'sourcePlan'->>'status' is distinct from 'approved'
    or jsonb_typeof(t.definition->'sourcePlan'->'reviewedStudentIds') is distinct from 'array'
    or not (t.definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id))
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
   payment_policy:=public.clearance_assert_payment_policy(c.term_id,t.definition,true);
   perform public.clearance_assert_payment_policy_state(c.term_id,c.state);
   select to_jsonb(i) into identity_row from public.clearance_roster_identities i where student_id=c.student_id;
  select to_jsonb(m) into membership_row from public.clearance_roster_memberships m where term_id=c.term_id and student_id=c.student_id;
  if identity_row is null or membership_row is null then raise exception 'Clearance roster changed. Reload and review.'; end if;
  proof:=jsonb_build_object('configurationGeneration',generation,'active',document->'active','approval',approval,
    'rosterRevision',roster_version,'identity',identity_row,'membership',membership_row);
  -- Existing evidence already binds the exact operational approved template.
  -- Broad CAS revisions and approval audit metadata must not invalidate durable
  -- signoffs when only an unrelated import or an unpublished draft changed.
  evidence_proof:=jsonb_build_object('identity',identity_row-'created_at','membership',membership_row-'created_at');
   if payment_policy is not null then
    proof:=proof||jsonb_build_object('paymentPolicy',payment_policy);
    evidence_proof:=evidence_proof||jsonb_build_object('paymentPolicy',payment_policy);
   end if;
  return jsonb_build_object(
    'evidenceToken',encode(sha256(convert_to(jsonb_build_array(tokens->>'evidenceToken',evidence_proof)::text,'UTF8')),'hex'),
    'transactionToken',encode(sha256(convert_to(jsonb_build_array(tokens->>'transactionToken',proof)::text,'UTF8')),'hex'));
end $$;

create or replace function public.clearance_read_atomic_case(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; definition jsonb; tokens jsonb; grants jsonb;
begin
  tokens:=public.clearance_source_tokens(p_case,p_actor);
  select * into strict c from public.clearance_cases where id=p_case;
  select t.definition into strict definition from public.clearance_template_versions t
    where template_id=c.template_id and term_id=c.term_id and revision=c.template_revision;
  select coalesce(jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id),'[]'::jsonb)
    into grants from public.clearance_access_grants g where g.subject=p_actor and g.term_id=c.term_id and ((public.clearance_payment_policy_context(c.term_id))->>'mode'<>'all_payables' or g.action not in ('override','verify_manual'));
  if c.state->'version' is distinct from to_jsonb(c.version)
    or c.state->'scope' is distinct from jsonb_build_object('templateId',c.template_id,'templateRevision',c.template_revision,'termId',c.term_id,'studentId',c.student_id)
  then raise exception 'Clearance state needs review.'; end if;
  return jsonb_build_object('caseId',c.id,'record',c.state,'template',definition,'grants',grants)||tokens;
end $$;

create or replace function public.clearance_commit_case(p_case uuid,p_actor text,p_expected_version bigint,p_expected_source text,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; f public.clearance_request_fences; entry jsonb; receipt jsonb;
begin
  -- Same lock order for every execution: source/auth tables -> case -> registry.
  perform public.clearance_source_fingerprint(p_case,p_actor);
  c:=public.clearance_fence_case(p_case,p_actor);
   perform public.clearance_assert_payment_policy_state(c.term_id,p_state);
  entry:=p_state->'audit'->-1;
   if entry->>'action'='sign' then perform public.clearance_assert_all_payables_paid(p_case,p_actor); end if;
  select * into f from public.clearance_request_fences where case_id=p_case and request_id=entry->>'requestId' for update;
  if not found or f.status is distinct from 'pending' or f.actor is distinct from p_actor
    or f.expected_version is distinct from p_expected_version or c.version is distinct from p_expected_version
    or f.scope_digest is distinct from public.clearance_case_scope_digest(c)
    or jsonb_typeof(entry->'commandDigest') is distinct from 'string'
    or f.command_digest is distinct from entry->>'commandDigest' then
    raise exception 'The original clearance request must be reconciled before saving.';
  end if;
  receipt:=public.clearance_commit_case_unfenced(p_case,p_actor,p_expected_version,p_expected_source,p_state);
  update public.clearance_request_fences set status='committed',committed_version=p_expected_version+1
    where case_id=p_case and request_id=f.request_id;
  return receipt;
end $$;
commit;
