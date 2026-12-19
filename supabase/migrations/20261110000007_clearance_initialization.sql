-- INACTIVE. Explicit operator plan/confirmation only; no caller grants or activation.
begin;
create table public.clearance_initialization_receipts (
 actor text not null, term_id text not null, template_id text not null, request_id text not null,
 plan jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(actor,term_id,template_id,request_id)
);
alter table public.clearance_initialization_receipts enable row level security;
revoke all on public.clearance_initialization_receipts from public,anon,authenticated,service_role;
create function public.clearance_initialization_plan(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare generation bigint; document jsonb; approval jsonb; ids jsonb; roster bigint;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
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
 return jsonb_build_object('termId',p_term,'templateId',p_template,'generation',generation,'revision',approval->'revision','digest',approval->'digest','rosterRevision',roster,'studentIds',ids,'template',approval->'template');
end $$;
create function public.clearance_initialize(p_actor text,p_term text,p_template text,p_request text,p_plan jsonb,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_plan jsonb; existing public.clearance_initialization_receipts; v_definition jsonb; student text; rev bigint; inserted integer:=0; n integer; result jsonb;
begin
 if p_confirmed is distinct from true or p_request is null or length(p_request) not between 1 and 128 or p_request ~ '[[:cntrl:]]' or octet_length(p_plan::text)>2097152 then raise exception 'Explicit initialization confirmation required'; end if;
 -- Serialize initialization attempts for this scope before acquiring shared policy locks.
 perform pg_advisory_xact_lock(hashtextextended(p_term||':'||p_template,0));
 current_plan:=public.clearance_initialization_plan(p_actor,p_term,p_template);
 select * into existing from public.clearance_initialization_receipts where actor=p_actor and term_id=p_term and template_id=p_template and request_id=p_request;
 if found then
  if existing.plan is distinct from p_plan then raise exception 'Request identity conflict'; end if;
  return existing.result;
 end if;
 if p_plan is distinct from current_plan then raise exception 'Initialization plan changed; review again'; end if;
 rev:=(current_plan->>'revision')::bigint;
 v_definition:=current_plan->'template';
 insert into public.clearance_template_versions(template_id,revision,term_id,definition) values(p_template,rev,p_term,v_definition) on conflict do nothing;
 if not exists(select 1 from public.clearance_template_versions where template_id=p_template and revision=rev and term_id=p_term and clearance_template_versions.definition=v_definition) then raise exception 'Existing template conflict'; end if;
 for student in select jsonb_array_elements_text(current_plan->'studentIds') loop
  insert into public.clearance_cases(template_id,template_revision,term_id,student_id,state)
   values(p_template,rev,p_term,student,jsonb_build_object('scope',jsonb_build_object('templateId',p_template,'templateRevision',rev,'termId',p_term,'studentId',student),'version',0,'overrides','[]'::jsonb,'signoffs','[]'::jsonb,'audit','[]'::jsonb)) on conflict do nothing;
  get diagnostics n=row_count; inserted:=inserted+n;
 end loop;
 result:=jsonb_build_object('requestId',p_request,'templateId',p_template,'termId',p_term,'revision',rev,'insertedCases',inserted,'reviewedCases',jsonb_array_length(current_plan->'studentIds'),'historicalReceipt',true);
 insert into public.clearance_initialization_receipts(actor,term_id,template_id,request_id,plan,result) values(p_actor,p_term,p_template,p_request,p_plan,result);
 return result;
end $$;
create function public.clearance_recover_initialization(p_actor text,p_term text,p_template text,p_request text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt jsonb;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 select result into receipt from public.clearance_initialization_receipts where actor=p_actor and term_id=p_term and template_id=p_template and request_id=p_request;
 return jsonb_build_object('status',case when receipt is null then 'unknown' else 'committed' end,'receipt',receipt,'automaticRetryAllowed',false);
end $$;
revoke all on function public.clearance_recover_initialization(text,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_initialization_plan(text,text,text),public.clearance_initialize(text,text,text,text,jsonb,boolean) from public,anon,authenticated,service_role;
commit;
