-- Unapplied integration migration. Requires existing payment/attendance schema.
-- Short SHARE locks prevent source phantoms/updates between fingerprint and commit.
-- This conservative first implementation may conflict on unrelated same-source
-- activity. Load/performance testing is required before production activation.
begin;
alter table public.clearance_access_grants drop constraint clearance_access_grants_action_check;
alter table public.clearance_access_grants add constraint clearance_access_grants_action_check check (action in ('read','configure','override','revoke','sign','verify_manual'));
alter table public.clearance_case_audit drop constraint clearance_case_audit_action_check;
alter table public.clearance_case_audit add constraint clearance_case_audit_action_check check (action in ('waive','hold','remove_override','sign','revoke','verify_manual','remove_manual_verification'));
alter table public.clearance_case_audit add column detail jsonb not null default '{}'::jsonb;

create function public.clearance_source_tokens(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; t public.clearance_template_versions; sources jsonb;
begin
  lock table public.admin_accounts, public.clearance_access_grants, public.clearance_template_versions,
    public.council_payables, public.council_payment_submissions,
    public.event_attendance_events, public.event_attendance_excuses,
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
  return jsonb_build_object(
    'evidenceToken',encode(sha256(convert_to((sources-'grants'-'account')::text,'UTF8')),'hex'),
    'transactionToken',encode(sha256(convert_to(sources::text,'UTF8')),'hex'));
end $$;

-- Transaction token includes current actor authorization; never use it as the
-- shared evidence token, which must be stable across different signatories.
create function public.clearance_source_fingerprint(p_case uuid,p_actor text)
returns text language sql security definer set search_path='' as $$
  select public.clearance_source_tokens(p_case,p_actor)->>'transactionToken';
$$;

create function public.clearance_commit_case(p_case uuid,p_actor text,p_expected_version bigint,p_expected_source text,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fingerprint text; c public.clearance_cases; entry jsonb; action_name text; role_name text; expected_scope jsonb; previous_audit jsonb;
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
    if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id and active and action='sign' and signoff_role=role_name) then raise exception 'Signing permission is required.'; end if;
  elsif action_name='revoke' then
    if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id and active and action='revoke') then raise exception 'Revocation permission is required.'; end if;
  elsif action_name in ('verify_manual','remove_manual_verification') then
    if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id and active and action='verify_manual') then raise exception 'Manual verification permission is required.'; end if;
  elsif action_name in ('waive','hold','remove_override') then
    if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id and active and action='override') then raise exception 'Override permission is required.'; end if;
  else raise exception 'Invalid clearance action.';
  end if;
  update public.clearance_cases set state=p_state,version=c.version+1,updated_at=clock_timestamp() where id=p_case;
  insert into public.clearance_case_audit(case_id,version,request_id,actor,action,target_id,reason,detail)
    values(p_case,c.version+1,entry->>'requestId',p_actor,action_name,role_name,coalesce(entry->>'reason',''),entry);
  return jsonb_build_object('caseId',p_case,'version',c.version+1);
end $$;
revoke all on function public.clearance_source_tokens(uuid,text), public.clearance_source_fingerprint(uuid,text), public.clearance_commit_case(uuid,text,bigint,text,jsonb) from public,anon,authenticated,service_role;
-- No execute privilege yet: deployment review must accept source-loader consistency,
-- session binding, table-lock performance and concurrent PostgreSQL race tests.
commit;
