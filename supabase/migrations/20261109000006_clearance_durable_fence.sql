-- INACTIVE / UNAPPLIED. No route activation, EXECUTE grants, credentials or live data.
-- A separate committed admission precedes execution. Pending never expires.
begin;
create table public.clearance_request_fences (
  case_id uuid not null references public.clearance_cases(id),
  request_id text not null check (length(request_id) between 1 and 128 and request_id !~ '[[:cntrl:]]'),
  actor text not null,
  command_digest text not null check (command_digest ~ '^[a-f0-9]{64}$'),
  scope_digest text not null check (scope_digest ~ '^[a-f0-9]{64}$'),
  expected_version bigint not null check (expected_version>=0 and expected_version<9007199254740991),
  status text not null default 'pending' check (status in ('pending','committed')),
  committed_version bigint,
  created_at timestamptz not null default clock_timestamp(),
  primary key(case_id,request_id),
  check ((status='pending' and committed_version is null) or
    (status='committed' and committed_version is not null and committed_version=expected_version+1))
);
create unique index clearance_one_pending_request on public.clearance_request_fences(case_id) where status='pending';
alter table public.clearance_request_fences enable row level security;
revoke all on public.clearance_request_fences from public,anon,authenticated,service_role;

create function public.clearance_case_scope_digest(c public.clearance_cases)
returns text language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(jsonb_build_array(c.id,c.term_id,c.template_id,c.template_revision,c.student_id)::text,'UTF8')),'hex');
$$;

-- Private authorization helper, independent of caller-controlled request IDs.
create function public.clearance_fence_case(p_case uuid,p_actor text)
returns public.clearance_cases language plpgsql security definer set search_path='' as $$
declare claims jsonb; c public.clearance_cases;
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
  lock table public.admin_accounts, public.clearance_access_grants in share mode;
  if p_actor like 'officer:%' and (
    jsonb_typeof(claims->'clearance_session_epoch') is distinct from 'string' or not exists (
    select 1 from public.admin_accounts a
    where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
      and claims->>'clearance_session_epoch'=a.session_epoch::text
  )) then raise exception 'Clearance access is required.'; end if;
  select * into c from public.clearance_cases where id=p_case for update;
  if not found or not exists(select 1 from public.clearance_access_grants g
    where g.subject=p_actor and g.term_id=c.term_id and g.action='read' and g.active)
    then raise exception 'Clearance access is required.'; end if;
  return c;
end $$;

-- Call only through a verified session transport. The existing observer performs
-- current claim/epoch/grant checks and obtains authorization -> case locks.
create function public.clearance_prepare_request(p_case uuid,p_actor text,p_request text,p_digest text,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; observation jsonb;
begin
  observation:=public.clearance_recover_request(p_case,p_actor,p_request,p_digest,p_expected_version);
  select * into strict c from public.clearance_cases where id=p_case for update;
  if not exists(select 1 from public.clearance_access_grants where subject=p_actor and term_id=c.term_id
    and active and action in ('sign','verify_manual','override','revoke')) then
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

-- Restore fencing with no original command or private browser persistence.
-- A different officer receives only a generic blocked state, not request metadata.
create function public.clearance_inspect_fence(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; f public.clearance_request_fences; observation jsonb; result jsonb;
begin
  c:=public.clearance_fence_case(p_case,p_actor);
  result:=jsonb_build_object('caseId',p_case,'observedVersion',c.version,'automaticRetryAllowed',false);
  select * into f from public.clearance_request_fences where case_id=p_case and status='pending' for update;
  if not found then
    -- No pending row is usable only with a consistent current case/audit ledger.
    -- Do not query a synthetic request ID: legitimate IDs could collide with it.
    if c.state->'version' is distinct from to_jsonb(c.version)
      or jsonb_typeof(c.state->'audit') is distinct from 'array' then
      return result || jsonb_build_object('status','blocked');
    end if;
    if jsonb_array_length(c.state->'audit')<>c.version
      or (select count(*) from public.clearance_case_audit where case_id=p_case)<>c.version
      or exists(select 1 from jsonb_array_elements(c.state->'audit') with ordinality h(entry,position)
        left join public.clearance_case_audit a on a.case_id=p_case and a.version=h.position
        where a.case_id is null or jsonb_typeof(h.entry) is distinct from 'object' or h.entry is distinct from a.detail
          or h.entry->'version' is distinct from to_jsonb(h.position)
          or jsonb_typeof(h.entry->'requestId') is distinct from 'string'
          or h.entry->>'requestId' is distinct from a.request_id
          or jsonb_typeof(h.entry->'actor') is distinct from 'string'
          or h.entry->>'actor' is distinct from a.actor
          or jsonb_typeof(h.entry->'action') is distinct from 'string'
          or h.entry->>'action' is distinct from a.action
          or jsonb_typeof(h.entry->'targetId') is distinct from 'string'
          or h.entry->>'targetId' is distinct from a.target_id
          or jsonb_typeof(h.entry->'reason') is distinct from 'string'
          or h.entry->>'reason' is distinct from a.reason) then
      return result || jsonb_build_object('status','blocked');
    end if;
    return result || jsonb_build_object('status','clear');
  end if;
  if f.actor is distinct from p_actor or f.scope_digest is distinct from public.clearance_case_scope_digest(c) then
    return result || jsonb_build_object('status','blocked');
  end if;
  -- Observation does not release a reservation: not_found is not cancellation.
  observation:=public.clearance_recover_request(p_case,p_actor,f.request_id,f.command_digest,f.expected_version);
  return result || jsonb_build_object('status','pending','requestId',f.request_id,
    'recoveryStatus',observation->>'status');
end $$;

-- Replace the old entry point, so existing callers cannot accidentally bypass the
-- fence. The unfenced implementation remains owner-only, with no exposed grants.
alter function public.clearance_commit_case(uuid,text,bigint,text,jsonb) rename to clearance_commit_case_unfenced;
create function public.clearance_commit_case(p_case uuid,p_actor text,p_expected_version bigint,p_expected_source text,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; f public.clearance_request_fences; entry jsonb; receipt jsonb;
begin
  -- Same lock order for every execution: source/auth tables -> case -> registry.
  perform public.clearance_source_fingerprint(p_case,p_actor);
  c:=public.clearance_fence_case(p_case,p_actor);
  entry:=p_state->'audit'->-1;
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
revoke all on function public.clearance_fence_case(uuid,text), public.clearance_case_scope_digest(public.clearance_cases),
  public.clearance_prepare_request(uuid,text,text,text,bigint),public.clearance_inspect_fence(uuid,text),
  public.clearance_commit_case(uuid,text,bigint,text,jsonb),
  public.clearance_commit_case_unfenced(uuid,text,bigint,text,jsonb)
  from public,anon,authenticated,service_role;
-- No cleanup, TTL release, cancellation, replay or activation is installed.
commit;
