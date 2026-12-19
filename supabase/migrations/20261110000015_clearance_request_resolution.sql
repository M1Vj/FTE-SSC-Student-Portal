-- INACTIVE / UNAPPLIED. Explicit request-resolution permission is NOT seeded.
-- Applying this migration and provisioning a resolver require separate approval.
-- Cancellation is terminal fencing, never a decision, replay or timeout release.
begin;

alter table public.clearance_access_grants drop constraint clearance_access_grants_action_check;
alter table public.clearance_access_grants add constraint clearance_access_grants_action_check
  check (action in ('read','configure','override','revoke','sign','verify_manual','resolve_request'));
alter table public.clearance_request_fences drop constraint clearance_request_fences_status_check;
alter table public.clearance_request_fences drop constraint clearance_request_fences_check;
alter table public.clearance_request_fences add constraint clearance_request_fences_status_check
  check (status in ('pending','committed','cancelled'));
alter table public.clearance_request_fences add constraint clearance_request_fences_check
  check ((status in ('pending','cancelled') and committed_version is null) or
    (status='committed' and committed_version is not null and committed_version=expected_version+1));

create table public.clearance_request_resolutions (
  case_id uuid not null,
  request_id text not null,
  original_actor text not null,
  resolved_by text not null,
  expected_version bigint not null check (expected_version>=0 and expected_version<9007199254740991),
  reason text not null check (length(reason) between 1 and 1000 and reason=btrim(reason) and reason !~ '[[:cntrl:]]'),
  resolved_at timestamptz not null default clock_timestamp(),
  primary key (case_id,request_id),
  foreign key (case_id,request_id) references public.clearance_request_fences(case_id,request_id)
);
alter table public.clearance_request_resolutions enable row level security;
revoke all on public.clearance_request_resolutions from public,anon,authenticated,service_role;

create function public.clearance_immutable_resolution() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Clearance request resolution history is immutable.' using errcode='55000';
end $$;
revoke all on function public.clearance_immutable_resolution() from public,anon,authenticated,service_role;
create trigger clearance_resolution_immutable before update or delete on public.clearance_request_resolutions
  for each row execute function public.clearance_immutable_resolution();

-- A private helper checks current identity, explicit resolver grant and a complete
-- consistent case/audit ledger while holding auth -> case locks. It never changes
-- the caller's claims or impersonates the original officer.
create function public.clearance_resolution_case(p_case uuid,p_actor text)
returns public.clearance_cases language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; claims jsonb;
begin
  claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  if p_actor is null or p_actor !~ '^officer:[a-f0-9-]{36}$'
    or claims->>'sub' is distinct from p_actor then
    raise exception 'A current officer identity is required for request resolution.';
  end if;
  c:=public.clearance_fence_case(p_case,p_actor);
  if p_actor !~ '^officer:[a-f0-9-]{36}$' or not exists(
    select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id
      and action='resolve_request' and active
  ) then raise exception 'Clearance request resolution permission is required.'; end if;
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
revoke all on function public.clearance_resolution_case(uuid,text) from public,anon,authenticated,service_role;

create function public.clearance_inspect_request_resolution(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; f public.clearance_request_fences;
begin
  c:=public.clearance_resolution_case(p_case,p_actor);
  select * into f from public.clearance_request_fences where case_id=p_case and status='pending' for update;
  if not found then
    return jsonb_build_object('caseId',p_case,'status','clear','observedVersion',c.version);
  end if;
  if f.scope_digest is distinct from public.clearance_case_scope_digest(c)
    or f.expected_version is distinct from c.version
    or exists(select 1 from public.clearance_case_audit where case_id=p_case and request_id=f.request_id)
    or exists(select 1 from public.clearance_request_resolutions where case_id=p_case and request_id=f.request_id) then
    raise exception 'The original clearance request must be reconciled.';
  end if;
  return jsonb_build_object('caseId',p_case,'status','pending','requestId',f.request_id,
    'expectedVersion',f.expected_version,'observedVersion',c.version,'createdAt',f.created_at);
end $$;
revoke all on function public.clearance_inspect_request_resolution(uuid,text) from public,anon,authenticated,service_role;

create function public.clearance_cancel_pending_request(
  p_case uuid,p_actor text,p_request text,p_expected_version bigint,p_reason text,p_confirmed boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; f public.clearance_request_fences; r public.clearance_request_resolutions;
begin
  if p_confirmed is distinct from true or p_request is null or length(p_request) not between 1 and 128
    or p_request ~ '[[:cntrl:]]' or p_expected_version is null or p_expected_version<0
    or p_expected_version>=9007199254740991 or p_reason is null or length(p_reason) not between 1 and 1000
    or p_reason<>btrim(p_reason) or p_reason ~ '[[:cntrl:]]' then
    raise exception 'An exact reviewed request, reason and confirmation are required.';
  end if;
  -- Same case-row lock as admission and decision commit serializes both orderings.
  c:=public.clearance_resolution_case(p_case,p_actor);
  select * into f from public.clearance_request_fences where case_id=p_case and request_id=p_request for update;
  if not found or f.expected_version is distinct from p_expected_version
    or f.scope_digest is distinct from public.clearance_case_scope_digest(c) then
    raise exception 'The exact original clearance request must be reviewed.';
  end if;
  if f.status='committed' then
    if not exists(select 1 from public.clearance_case_audit where case_id=p_case and request_id=p_request
      and actor=f.actor and version=f.committed_version) then
      raise exception 'The original clearance request must be reconciled.';
    end if;
    return jsonb_build_object('caseId',p_case,'requestId',p_request,'status','committed',
      'observedVersion',c.version,'reloadRequired',true,'automaticRetryAllowed',false);
  end if;
  if f.status='cancelled' then
    select * into r from public.clearance_request_resolutions where case_id=p_case and request_id=p_request;
    if not found or r.original_actor is distinct from f.actor or r.expected_version is distinct from f.expected_version then
      raise exception 'The original clearance request must be reconciled.';
    end if;
  else
    if f.status is distinct from 'pending' or c.version is distinct from f.expected_version
      or exists(select 1 from public.clearance_case_audit where case_id=p_case and request_id=p_request)
      or exists(select 1 from public.clearance_request_resolutions where case_id=p_case and request_id=p_request) then
      raise exception 'The original clearance request must be reconciled.';
    end if;
    insert into public.clearance_request_resolutions(case_id,request_id,original_actor,resolved_by,expected_version,reason)
      values(p_case,p_request,f.actor,p_actor,f.expected_version,p_reason);
    update public.clearance_request_fences set status='cancelled' where case_id=p_case and request_id=p_request;
  end if;
  -- Historical ID and audit are retained. Existing prepare rejects any reused ID;
  -- existing commit requires pending, so every delayed original is rejected.
  return jsonb_build_object('caseId',p_case,'requestId',p_request,'status','cancelled',
    'observedVersion',c.version,'reloadRequired',true,'automaticRetryAllowed',false);
end $$;
revoke all on function public.clearance_cancel_pending_request(uuid,text,text,bigint,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.clearance_inspect_request_resolution(uuid,text),
  public.clearance_cancel_pending_request(uuid,text,text,bigint,text,boolean) to fte_clearance_runtime;

-- The exact runtime whitelist is extended below. No login or membership is made.

create or replace function public.clearance_assert_runtime_acl() returns boolean
language plpgsql security invoker set search_path='' as $$
declare execution_role oid; login_role oid; allowed oid[]; who name; r record;
begin
 select oid into execution_role from pg_catalog.pg_roles where rolname='fte_clearance_runtime';
 select oid into login_role from pg_catalog.pg_roles where rolname=session_user;
 if current_user<>'fte_clearance_runtime' or execution_role is null or login_role is null or login_role=execution_role then
   raise exception 'Clearance runtime access configuration unavailable.';
 end if;
 for r in select * from pg_catalog.pg_roles where oid in(execution_role,login_role) loop
   if r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls or r.rolinherit
      or (r.oid=execution_role and r.rolcanlogin) or (r.oid=login_role and not r.rolcanlogin) then
     raise exception 'Clearance runtime access configuration unavailable.';
   end if;
 end loop;
 if exists(select 1 from pg_catalog.pg_auth_members where member=execution_role)
    or (select count(*) from pg_catalog.pg_auth_members where member=login_role)<>1
    or not exists(select 1 from pg_catalog.pg_auth_members where member=login_role and roleid=execution_role and not admin_option
      and coalesce((to_jsonb(pg_auth_members)->>'inherit_option')::boolean,false)=false
      and coalesce((to_jsonb(pg_auth_members)->>'set_option')::boolean,true)=true) then
   raise exception 'Clearance runtime access configuration unavailable.';
 end if;
 if exists(select 1 from pg_catalog.pg_shdepend where refclassid='pg_catalog.pg_authid'::regclass and refobjid in(execution_role,login_role) and deptype='o') then
   raise exception 'Clearance runtime access configuration unavailable.';
 end if;
 allowed:=array[
 'public.clearance_assert_runtime_acl()'::regprocedure::oid,
 'public.clearance_read_officer_context(text,text,text,bigint,text,uuid,uuid)'::regprocedure::oid,
 'public.clearance_read_atomic_case(uuid,text)'::regprocedure::oid,
 'public.clearance_read_scoped_source(uuid,text,text,text,uuid)'::regprocedure::oid,
 'public.clearance_inspect_fence(uuid,text)'::regprocedure::oid,
 'public.clearance_prepare_request(uuid,text,text,text,bigint)'::regprocedure::oid,
 'public.clearance_recover_request(uuid,text,text,text,bigint)'::regprocedure::oid,
 'public.clearance_commit_case(uuid,text,bigint,text,jsonb)'::regprocedure::oid,
 'public.clearance_inspect_request_resolution(uuid,text)'::regprocedure::oid,
 'public.clearance_cancel_pending_request(uuid,text,text,bigint,text,boolean)'::regprocedure::oid];
 if exists(select 1 from pg_catalog.pg_proc where oid=any(allowed) and (proowner in(execution_role,login_role)
   or (proname='clearance_assert_runtime_acl' and (prosecdef or proconfig is distinct from array['search_path=""']))
   or (proname<>'clearance_assert_runtime_acl' and (not prosecdef or proconfig is distinct from array['search_path=""'])))) then
   raise exception 'Clearance runtime access configuration unavailable.';
 end if;
 foreach who in array array[current_user,session_user] loop
   if pg_catalog.has_database_privilege(who,current_database(),'CREATE')
     or pg_catalog.has_database_privilege(who,current_database(),'CONNECT WITH GRANT OPTION')
     or pg_catalog.has_schema_privilege(who,'public','USAGE WITH GRANT OPTION') then
     raise exception 'Clearance runtime access configuration unavailable.';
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
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and c.relkind in('r','p','v','m','f')
       and case when c.relkind in('r','p','v','m','f') then (pg_catalog.has_table_privilege(who,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or pg_catalog.has_any_column_privilege(who,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) else false end)
     or exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and c.relkind='S'
       and case when c.relkind='S' then pg_catalog.has_sequence_privilege(who,c.oid,'USAGE,SELECT,UPDATE') else false end)
     or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname='pg_catalog' and p.proacl is not null and pg_catalog.has_function_privilege(who,p.oid,'EXECUTE'))
     or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname !~ '^pg_' and n.nspname<>'information_schema' and not(p.oid=any(allowed))
       and pg_catalog.has_function_privilege(who,p.oid,'EXECUTE')) then
     raise exception 'Clearance runtime access configuration unavailable.';
   end if;
 end loop;
 if exists(select 1 from unnest(allowed) a where not pg_catalog.has_function_privilege(current_user,a,'EXECUTE')
    or pg_catalog.has_function_privilege(current_user,a,'EXECUTE WITH GRANT OPTION')
    or pg_catalog.has_function_privilege(session_user,a,'EXECUTE WITH GRANT OPTION')) then
   raise exception 'Clearance runtime access configuration unavailable.';
 end if;
 return true;
end $$;
commit;
