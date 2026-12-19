-- INACTIVE / UNAPPLIED: immutable draft plan storage only. Never imports students.
-- No caller gets EXECUTE; trusted session transport must be reviewed before activation.
begin;
create table public.clearance_roster_plans (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  term_id text not null,
  request_id text not null,
  payload_text text not null check (octet_length(payload_text) between 2 and 2097152),
  payload_digest text not null check (payload_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  unique(actor,term_id,request_id),
  check (expires_at > created_at)
);
create table public.clearance_roster_plan_audit (
  plan_id uuid primary key references public.clearance_roster_plans(id),
  actor text not null,
  term_id text not null,
  payload_digest text not null,
  action text not null check (action='stage_draft'),
  created_at timestamptz not null default now()
);
alter table public.clearance_roster_plans enable row level security;
alter table public.clearance_roster_plan_audit enable row level security;
revoke all on public.clearance_roster_plans,public.clearance_roster_plan_audit from public,anon,authenticated,service_role;

create function public.clearance_assert_roster_plan_access(p_actor text,p_term text)
returns void language plpgsql security definer set search_path='' as $$
declare claims jsonb; grant_count integer;
begin
  claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  if jsonb_typeof(claims) is distinct from 'object'
    or claims->>'role' is distinct from 'authenticated'
    or claims->>'sub' is distinct from p_actor
    or claims->>'clearance_subject' is distinct from p_actor
    or p_actor is null or p_actor !~ '^(env|officer):[^[:space:][:cntrl:]]{1,190}$'
    or p_term is null or length(p_term) not between 1 and 200 or p_term<>btrim(p_term)
    or p_term ~ '[[:cntrl:]]'
  then raise exception 'Roster plan access required'; end if;
  if p_actor like 'officer:%' then
    perform 1 from public.admin_accounts a
      where 'officer:'||a.id::text=p_actor and a.council_id='fte-ssc' and a.active
      and jsonb_typeof(claims->'clearance_session_epoch')='string'
      and claims->>'clearance_session_epoch'=a.session_epoch::text for share;
    if not found then raise exception 'Roster plan access required'; end if;
  end if;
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

create function public.clearance_stage_roster_plan(p_actor text,p_term text,p_request text,p_payload text,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare document jsonb; saved public.clearance_roster_plans; inserted uuid;
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  if p_request is null or length(p_request) not between 1 and 128 or p_request<>btrim(p_request) or p_request ~ '[[:cntrl:]]'
    or p_payload is null or octet_length(p_payload) not between 2 and 2097152
    or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
    or encode(sha256(convert_to(p_payload,'UTF8')),'hex')<>p_digest
  then raise exception 'Invalid roster draft'; end if;
  document:=p_payload::jsonb;
  if jsonb_typeof(document) is distinct from 'object'
    or document->>'actor' is distinct from p_actor or document->>'termId' is distinct from p_term
    or document->>'mode' is distinct from 'draft_only'
    or document->>'requestId' is distinct from p_request
    or jsonb_typeof(document->'sourceAudit') is distinct from 'object'
    or jsonb_typeof(document->'plan') is distinct from 'object'
  then raise exception 'Invalid roster draft'; end if;
  -- Concurrent identical keys serialize on the unique constraint. Never overwrite a draft.
  insert into public.clearance_roster_plans(actor,term_id,request_id,payload_text,payload_digest)
    values(p_actor,p_term,p_request,p_payload,p_digest)
    on conflict(actor,term_id,request_id) do nothing returning id into inserted;
  select * into strict saved from public.clearance_roster_plans
    where actor=p_actor and term_id=p_term and request_id=p_request;
  if saved.payload_digest<>p_digest or saved.payload_text<>p_payload then raise exception 'Roster request conflict'; end if;
  if saved.expires_at<=now() then raise exception 'Roster draft expired'; end if;
  if inserted is not null then
    insert into public.clearance_roster_plan_audit(plan_id,actor,term_id,payload_digest,action)
      values(saved.id,p_actor,p_term,p_digest,'stage_draft');
  end if;
  return jsonb_build_object('mode','draft_only','planId',saved.id,'digest',saved.payload_digest,'expiresAt',saved.expires_at);
end $$;

create function public.clearance_recover_roster_plan(p_actor text,p_term text,p_request text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.clearance_roster_plans;
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  select * into saved from public.clearance_roster_plans where actor=p_actor and term_id=p_term and request_id=p_request;
  if not found then return jsonb_build_object('status','not_found','automaticRetryAllowed',false); end if;
  if saved.expires_at<=now() then return jsonb_build_object('status','expired','automaticRetryAllowed',false); end if;
  return jsonb_build_object('status','stored','mode','draft_only','planId',saved.id,'digest',saved.payload_digest,
    'payloadText',saved.payload_text,'expiresAt',saved.expires_at,'automaticRetryAllowed',false);
end $$;

revoke all on function public.clearance_assert_roster_plan_access(text,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_stage_roster_plan(text,text,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_recover_roster_plan(text,text,text) from public,anon,authenticated,service_role;
-- No update/delete/consume/import RPC. Stage receipts mean a draft was stored, not imported.
commit;
