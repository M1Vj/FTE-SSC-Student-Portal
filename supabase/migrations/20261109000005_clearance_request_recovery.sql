-- INACTIVE / UNAPPLIED. No routes, credentials, claims, data writes or EXECUTE grants.
-- Requires the trusted identity/session transport gate and real PostgreSQL race
-- acceptance before use. This observer acquires locks but changes no records.
begin;
create function public.clearance_recover_request(
  p_case uuid, p_actor text, p_request text, p_digest text, p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  claims jsonb; c public.clearance_cases; receipt public.clearance_case_audit;
  result jsonb; matches jsonb;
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
  if not found or not exists (
    select 1 from public.clearance_access_grants g
    where g.subject=p_actor and g.term_id=c.term_id and g.action='read' and g.active
  ) then raise exception 'Clearance access is required.'; end if;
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
revoke all on function public.clearance_recover_request(uuid,text,text,text,bigint)
  from public,anon,authenticated,service_role;
commit;
