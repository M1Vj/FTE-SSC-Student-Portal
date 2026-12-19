-- INACTIVE / UNAPPLIED. Private recovery metadata only; no EXECUTE grants.
begin;
create table public.clearance_roster_recovery_journal (
  handle uuid primary key,
  actor text not null,
  session_scope text not null check(session_scope ~ '^[A-Za-z0-9_-]{8,200}$'),
  epoch bigint,
  term_id text not null,
  stage_id uuid not null unique,
  application_id uuid not null unique,
  application jsonb,
  created_at timestamptz not null default now(),
  check(epoch is null or epoch between 1 and 9007199254740991)
);
alter table public.clearance_roster_recovery_journal enable row level security;
revoke all on public.clearance_roster_recovery_journal from public,anon,authenticated,service_role;
create index clearance_roster_recovery_scope on public.clearance_roster_recovery_journal(actor,session_scope,handle);

create function public.clearance_roster_journal(p_actor text,p_scope text,p_epoch bigint,p_op text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb; r public.clearance_roster_recovery_journal; expected jsonb; req jsonb; answer jsonb; lim integer; cursor_id uuid;
begin
  claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  if claims->>'role' is distinct from 'authenticated' or claims->>'sub' is distinct from p_actor
    or claims->>'clearance_subject' is distinct from p_actor
    or claims->>'clearance_recovery_scope' is distinct from p_scope
    or p_scope is null or p_scope !~ '^[A-Za-z0-9_-]{8,200}$'
    or p_actor is null or p_actor !~ '^(env|officer):[^[:space:][:cntrl:]]{1,190}$'
    or jsonb_typeof(p_data) is distinct from 'object'
  then raise exception 'Journal access required'; end if;
  if p_actor like 'officer:%' then
    perform 1 from public.admin_accounts where 'officer:'||id::text=p_actor and council_id='fte-ssc'
      and active and session_epoch=p_epoch and claims->>'clearance_session_epoch'=p_epoch::text for share;
    if not found then raise exception 'Journal access required'; end if;
  elsif p_epoch is not null then raise exception 'Journal access required'; end if;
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
revoke all on function public.clearance_roster_journal(text,text,bigint,text,jsonb) from public,anon,authenticated,service_role;
commit;
