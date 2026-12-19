-- INACTIVE / UNAPPLIED. No grants seeded and no caller receives EXECUTE.
-- Distinct roster identity/membership ledger; never changes attendance/payments.
begin;
create table public.clearance_roster_revision (
  singleton boolean primary key default true check(singleton),
  revision bigint not null default 0 check(revision between 0 and 9007199254740991)
);
insert into public.clearance_roster_revision(singleton,revision) values(true,0);
create table public.clearance_roster_identities (
  student_id text primary key check(student_id ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  display_name text not null check(length(btrim(display_name)) between 1 and 160),
  created_at timestamptz not null default now()
);
create table public.clearance_roster_memberships (
  term_id text not null check(length(btrim(term_id)) between 1 and 200),
  student_id text not null references public.clearance_roster_identities(student_id),
  created_at timestamptz not null default now(), primary key(term_id,student_id)
);
create table public.clearance_roster_import_grants (
  subject text not null,term_id text not null,active boolean not null default false,
  primary key(subject,term_id)
);
create table public.clearance_roster_import_receipts (
  actor text not null,term_id text not null,request_id text not null,
  plan_id uuid not null unique references public.clearance_roster_plans(id),
  payload_digest text not null,revision bigint not null,
  inserted_identities integer not null,inserted_memberships integer not null,
  created_at timestamptz not null default now(),primary key(actor,term_id,request_id)
);
create table public.clearance_roster_import_audit (
  plan_id uuid primary key references public.clearance_roster_import_receipts(plan_id),
  actor text not null,term_id text not null,request_id text not null,
  payload_digest text not null,revision bigint not null,
  source_audit jsonb not null,attestations jsonb not null,
  inserted_identities jsonb not null,inserted_memberships jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.clearance_roster_revision enable row level security;
alter table public.clearance_roster_identities enable row level security;
alter table public.clearance_roster_memberships enable row level security;
alter table public.clearance_roster_import_grants enable row level security;
alter table public.clearance_roster_import_receipts enable row level security;
alter table public.clearance_roster_import_audit enable row level security;
revoke all on public.clearance_roster_revision,public.clearance_roster_identities,public.clearance_roster_memberships,public.clearance_roster_import_grants,public.clearance_roster_import_receipts,public.clearance_roster_import_audit from public,anon,authenticated,service_role;

create function public.clearance_assert_roster_import_access(p_actor text,p_term text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  perform 1 from public.clearance_roster_import_grants where subject=p_actor and term_id=p_term and active for share;
  if not found then raise exception 'Explicit roster import access required'; end if;
end $$;

create function public.clearance_roster_snapshot(p_actor text,p_term text,p_ids jsonb)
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
    'identities',coalesce((select jsonb_agg(jsonb_build_object('studentId',student_id,'name',display_name) order by student_id) from public.clearance_roster_identities where student_id in(select jsonb_array_elements_text(p_ids))),'[]'::jsonb),
    'memberships',coalesce((select jsonb_agg(jsonb_build_object('termId',term_id,'studentId',student_id) order by student_id) from public.clearance_roster_memberships where term_id=p_term),'[]'::jsonb));
end $$;

create function public.clearance_apply_roster_plan(p_actor text,p_term text,p_request text,p_plan uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare version bigint; draft public.clearance_roster_plans; receipt public.clearance_roster_import_receipts;
  doc jsonb; plan jsonb; source jsonb; row_data jsonb; proof jsonb; expected jsonb;
  id text; name text; old_name text; member boolean; n integer; ordinal integer;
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
    select display_name into old_name from public.clearance_roster_identities where student_id=id;
    if found then
      if expected->'identity' is distinct from jsonb_build_object('studentId',id,'name',old_name)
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
  if plan->'identities' is distinct from new_ids or plan->'memberships' is distinct from new_members then raise exception 'Roster actions changed'; end if;
  insert into public.clearance_roster_identities(student_id,display_name) select value->>'studentId',value->>'name' from jsonb_array_elements(new_ids);
  insert into public.clearance_roster_memberships(term_id,student_id) select p_term,value->>'studentId' from jsonb_array_elements(new_members);
  update public.clearance_roster_revision set revision=version+1 where singleton;
  insert into public.clearance_roster_import_receipts(actor,term_id,request_id,plan_id,payload_digest,revision,inserted_identities,inserted_memberships)
    values(p_actor,p_term,p_request,p_plan,p_digest,version+1,jsonb_array_length(new_ids),jsonb_array_length(new_members));
  insert into public.clearance_roster_import_audit(plan_id,actor,term_id,request_id,payload_digest,revision,source_audit,attestations,inserted_identities,inserted_memberships)
    values(p_plan,p_actor,p_term,p_request,p_digest,version+1,source,plan->'attestations',new_ids,new_members);
  return jsonb_build_object('status','applied','requestId',p_request,'planId',p_plan,'digest',p_digest,'revision',version+1,'insertedIdentities',jsonb_array_length(new_ids),'insertedMemberships',jsonb_array_length(new_members),'historicalReceipt',true);
end $$;

create function public.clearance_recover_roster_import(p_actor text,p_term text,p_request text,p_plan uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt public.clearance_roster_import_receipts;
begin
  perform public.clearance_assert_roster_import_access(p_actor,p_term);
  if p_request is null or length(p_request) not between 1 and 128 or p_request<>btrim(p_request) or p_request ~ '[[:cntrl:]]'
    or p_plan is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'Invalid roster request'; end if;
  select * into receipt from public.clearance_roster_import_receipts where actor=p_actor and term_id=p_term and request_id=p_request;
  if not found then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
  if receipt.plan_id is distinct from p_plan or receipt.payload_digest is distinct from p_digest then raise exception 'Roster request conflict'; end if;
  return jsonb_build_object('status','applied','requestId',p_request,'planId',p_plan,'digest',p_digest,'revision',receipt.revision,'insertedIdentities',receipt.inserted_identities,'insertedMemberships',receipt.inserted_memberships,'historicalReceipt',true);
end $$;
revoke all on function public.clearance_assert_roster_import_access(text,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_roster_snapshot(text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.clearance_apply_roster_plan(text,text,text,uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_recover_roster_import(text,text,text,uuid,text) from public,anon,authenticated,service_role;
commit;
