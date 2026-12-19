-- Explicit primary management authority only. No accounts, permissions or signoffs
-- are seeded. A configured template supplies offices; signing grants remain TERM-wide.
begin;
create table public.clearance_office_management_grants (
 subject text not null check(subject ~ '^primary:[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 council_id text not null references public.councils(id),
 term_id text not null references public.academic_terms(id),
 template_id text not null check(length(template_id) between 1 and 200 and template_id=btrim(template_id)),
 active boolean not null default true,
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 created_at timestamptz not null default clock_timestamp(),
 primary key(subject,council_id,term_id,template_id)
);
create table public.clearance_office_requests (
 request_id uuid primary key,
 actor text not null,
 actor_epoch bigint not null check(actor_epoch between 1 and 9007199254740991),
 council_id text not null,
 term_id text not null,
 template_id text not null,
 account_id uuid not null references public.admin_accounts(id),
 office text not null check(length(office) between 1 and 200 and office=btrim(office)),
 command jsonb not null check(jsonb_typeof(command)='object' and octet_length(command::text)<=16384),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 status text not null default 'pending' check(status in('pending','committed','cancelled')),
 receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),
 check((status='committed' and jsonb_typeof(receipt)='object') or (status in('pending','cancelled') and receipt is null))
);
-- Permissions are term-wide, so another template cannot evade an unresolved request.
create unique index clearance_office_one_pending on public.clearance_office_requests(term_id,account_id,office) where status='pending';
create index clearance_office_pending_actor on public.clearance_office_requests(actor,term_id,template_id,request_id) where status='pending';
create table public.clearance_office_audit (
 request_id uuid not null references public.clearance_office_requests(request_id),
 event text not null check(event in('committed','cancelled')),
 actor text not null,
 actor_epoch bigint not null,
 reason text not null check(length(reason) between 1 and 500 and reason=btrim(reason) and reason !~ '[[:cntrl:]]'),
 detail jsonb not null check(jsonb_typeof(detail)='object'),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(request_id)
);
-- Unknown preparation can be terminally cancelled without its missing digest.
-- This is never dispatch permission. A late preparation with this ID must refuse.
create table public.clearance_office_precancellations (
 request_id uuid primary key,
 actor text not null,
 actor_epoch bigint not null,
 council_id text not null,
 term_id text not null,
 template_id text not null,
 reason text not null check(length(reason) between 1 and 500 and reason=btrim(reason) and reason !~ '[[:cntrl:]]'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.clearance_office_management_grants enable row level security;
alter table public.clearance_office_requests enable row level security;
alter table public.clearance_office_audit enable row level security;
alter table public.clearance_office_precancellations enable row level security;
revoke all on public.clearance_office_management_grants,public.clearance_office_requests,public.clearance_office_audit from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;
revoke all on public.clearance_office_precancellations from public,anon,authenticated,service_role,fte_clearance_operator,fte_clearance_runtime;
create function public.clearance_office_audit_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Office administration audit is immutable'; end $$;
revoke all on function public.clearance_office_audit_immutable() from public,anon,authenticated,service_role;
create trigger clearance_office_audit_immutable before update or delete or truncate on public.clearance_office_audit for each statement execute function public.clearance_office_audit_immutable();
create trigger clearance_office_precancellations_immutable before update or delete or truncate on public.clearance_office_precancellations for each statement execute function public.clearance_office_audit_immutable();

create function public.clearance_office_administration(p_actor text,p_term text,p_template text,p_operation text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare epoch bigint; generation bigint:=0; document jsonb; approval jsonb; configuration jsonb:='null'::jsonb;
 accounts jsonb; pending jsonb; answer jsonb; account_row public.admin_accounts; sg public.clearance_access_grants; rg public.clearance_access_grants;
 req public.clearance_office_requests; expected jsonb; command jsonb; command_digest text; role_name text; account_id uuid; request_id uuid;
 account_after uuid; pending_after uuid; next_account uuid; next_pending uuid; before_grants jsonb; receipt jsonb; why text;
begin
 if p_actor is null or p_actor !~ '^primary:[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
 or p_term is null or length(p_term) not between 1 and 200 or p_term<>btrim(p_term) or p_term ~ '[[:cntrl:]]'
 or p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) or p_template ~ '[[:cntrl:]]'
 or p_operation is null or p_operation not in('list','prepare','apply','inspect','cancel')
 or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>16384
 then raise exception 'Office administration access required'; end if;
 -- Auth/grants precede configuration consistently with existing source/commit paths.
 -- EXCLUSIVE blocks grant ROW SHARE readers too; SHARE ROW EXCLUSIVE would permit
 -- config-head -> target-grant-row inversion with existing FOR SHARE authorization.
 lock table public.admin_primary_accounts,public.admin_accounts in share row exclusive mode;
 lock table public.clearance_access_grants in exclusive mode;
 lock table public.clearance_office_management_grants in share row exclusive mode;
 epoch:=public.clearance_assert_operator_session(p_actor);
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 if not exists(select 1 from public.clearance_office_management_grants where subject=p_actor and council_id='fte-ssc' and term_id=p_term and template_id=p_template and active)
 then raise exception 'Office administration access required'; end if;
 lock table public.academic_terms in share mode;
 if not exists(select 1 from public.academic_terms where id=p_term and council_id='fte-ssc') then raise exception 'Office administration scope required'; end if;
 -- The installed server-owned setup scope defines this release term. No date or
 -- display-name inference, implicit council switch or invented current-term policy.
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share row exclusive mode;
 select h.generation,s.state into generation,document from public.clearance_configuration_heads h
 left join public.clearance_configuration_history s using(template_id,term_id,generation)
 where h.template_id=p_template and h.term_id=p_term;
 generation:=coalesce(generation,0);
 if document->'active' is not null and document->'active'<>'null'::jsonb then
  select x into strict approval from jsonb_array_elements(document->'approvals') x
   where x->'revision'=document->'active'->'revision' and x->>'digest'=document->'active'->>'digest';
  if approval->'template'->>'id' is distinct from p_template or approval->'template'->>'termId' is distinct from p_term
   or approval->'template'->'revision' is distinct from document->'active'->'revision'
   or approval->>'digest' !~ '^[a-f0-9]{64}$' or approval->>'digest' is null
   or jsonb_typeof(approval->'template'->'signoffRoles') is distinct from 'array'
   or jsonb_array_length(approval->'template'->'signoffRoles') not between 1 and 20
   or exists(select 1 from jsonb_array_elements(approval->'template'->'signoffRoles') r where jsonb_typeof(r)<>'string' or length(r#>>'{}') not between 1 and 200 or r#>>'{}'<>btrim(r#>>'{}') or r#>>'{}' ~ '[[:cntrl:]]')
   or (select count(distinct r) from jsonb_array_elements(approval->'template'->'signoffRoles') r)<>jsonb_array_length(approval->'template'->'signoffRoles')
  then raise exception 'Published office configuration unavailable'; end if;
  configuration:=jsonb_build_object('generation',generation,'revision',document->'active'->'revision','digest',approval->>'digest','offices',approval->'template'->'signoffRoles');
 end if;
 if p_operation='list' then
  if (select count(*) from jsonb_object_keys(p_input))<>2 or not(p_input ?& array['accountAfter','pendingAfter'])
   or (p_input->'accountAfter'<>'null'::jsonb and jsonb_typeof(p_input->'accountAfter')<>'string')
   or (p_input->'pendingAfter'<>'null'::jsonb and jsonb_typeof(p_input->'pendingAfter')<>'string') then raise exception 'Invalid office page'; end if;
  account_after:=(p_input->>'accountAfter')::uuid; pending_after:=(p_input->>'pendingAfter')::uuid;
  select coalesce(jsonb_agg(x.item order by x.id),'[]'::jsonb) into accounts from (
   select a.id,jsonb_build_object('id',a.id,'label',a.email,'version',a.version,'epoch',a.session_epoch,'active',a.active,
    'setupComplete',coalesce(a.password_hash ~ '^scrypt[$][a-f0-9]{32}[$][a-f0-9]{128}$',false) and a.setup_token_hash is null,
    'readGrant',(select jsonb_build_object('active',g.active,'version',g.version) from public.clearance_access_grants g where g.subject='officer:'||a.id::text and g.term_id=p_term and g.action='read'),
    'signGrants',(select coalesce(jsonb_agg(jsonb_build_object('office',g.signoff_role,'active',g.active,'version',g.version) order by g.signoff_role),'[]'::jsonb) from public.clearance_access_grants g where g.subject='officer:'||a.id::text and g.term_id=p_term and g.action='sign')) item
   from public.admin_accounts a where a.council_id='fte-ssc' and (account_after is null or a.id>account_after) order by a.id limit 25
  ) x;
  if jsonb_array_length(accounts)=25 and exists(select 1 from public.admin_accounts where council_id='fte-ssc' and id>(accounts->-1->>'id')::uuid) then next_account:=(accounts->-1->>'id')::uuid; end if;
  select coalesce(jsonb_agg(x.item order by x.request_id),'[]'::jsonb) into pending from (
   select r.request_id,jsonb_build_object('requestId',r.request_id,'digest',r.digest,'command',r.command,'preparedEpoch',r.actor_epoch,'status',r.status,'receipt',r.receipt) item
   from public.clearance_office_requests r where r.actor=p_actor and r.council_id='fte-ssc' and r.term_id=p_term and r.template_id=p_template and r.status='pending'
   and (pending_after is null or r.request_id>pending_after) order by r.request_id limit 20
  ) x;
  if jsonb_array_length(pending)=20 and exists(select 1 from public.clearance_office_requests where actor=p_actor and council_id='fte-ssc' and term_id=p_term and template_id=p_template and status='pending' and request_id>(pending->-1->>'requestId')::uuid) then next_pending:=(pending->-1->>'requestId')::uuid; end if;
  answer:=jsonb_build_object('termId',p_term,'templateId',p_template,'configuration',configuration,'accounts',accounts,'nextAccountCursor',next_account,'pending',pending,'nextPendingCursor',next_pending);
  if octet_length(answer::text)>524288 then raise exception 'Office page exceeds bound'; end if;
  return answer;
 end if;
 if p_operation='prepare' then
  command:=p_input;
  if (select count(*) from jsonb_object_keys(command))<>7 or not(command ?& array['requestId','operation','accountId','office','reason','grantReadAccess','expected'])
   or command->>'operation' is null or command->>'operation' not in('assign','revoke')
   or jsonb_typeof(command->'requestId') is distinct from 'string' or jsonb_typeof(command->'accountId') is distinct from 'string'
   or command->>'requestId' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
   or command->>'accountId' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
   or jsonb_typeof(command->'office') is distinct from 'string' or length(command->>'office') not between 1 and 200 or command->>'office'<>btrim(command->>'office') or command->>'office' ~ '[[:cntrl:]]'
   or jsonb_typeof(command->'reason') is distinct from 'string' or length(command->>'reason') not between 1 and 500 or command->>'reason'<>btrim(command->>'reason') or command->>'reason' ~ '[[:cntrl:]]'
   or jsonb_typeof(command->'grantReadAccess') is distinct from 'boolean'
   or jsonb_typeof(command->'expected') is distinct from 'object'
  then raise exception 'Invalid office command'; end if;
  expected:=command->'expected';
  if (select count(*) from jsonb_object_keys(expected))<>8 or not(expected ?& array['accountVersion','accountEpoch','signVersion','readVersion','signActive','readActive','configurationGeneration','configurationDigest'])
   or jsonb_typeof(expected->'accountVersion') is distinct from 'number' or (expected->>'accountVersion')::bigint not between 1 and 9007199254740991
   or jsonb_typeof(expected->'accountEpoch') is distinct from 'number' or (expected->>'accountEpoch')::bigint not between 1 and 9007199254740991
   or jsonb_typeof(expected->'configurationGeneration') is distinct from 'number' or (expected->>'configurationGeneration')::bigint not between 0 and 9007199254740991
  then raise exception 'Invalid office versions'; end if;
  request_id:=(command->>'requestId')::uuid;
  if exists(select 1 from public.clearance_office_precancellations c where c.request_id=request_id) then raise exception 'Office request was terminally cancelled before preparation'; end if;
  command_digest:=encode(sha256(convert_to(command::text,'UTF8')),'hex');
  select * into req from public.clearance_office_requests where clearance_office_requests.request_id=request_id for update;
  if found then
   if req.actor<>p_actor or req.term_id<>p_term or req.template_id<>p_template or req.council_id<>'fte-ssc' or req.command is distinct from command or req.digest<>command_digest then raise exception 'Office request conflict'; end if;
   return jsonb_build_object('requestId',req.request_id,'digest',req.digest,'command',req.command,'preparedEpoch',req.actor_epoch,'status',req.status,'receipt',req.receipt);
  end if;
 else
  if (select count(*) from jsonb_object_keys(p_input))<>(case when p_operation='cancel' then 4 when p_operation='apply' then 3 else 2 end)
   or not(p_input ?& array['requestId','digest']) or jsonb_typeof(p_input->'requestId') is distinct from 'string'
   or not((jsonb_typeof(p_input->'digest')='string' and p_input->>'digest' ~ '^[a-f0-9]{64}$') or (p_operation<>'apply' and p_input->'digest'='null'::jsonb))
   or (p_operation in('apply','cancel') and p_input->'confirmed' is distinct from 'true'::jsonb)
   or (p_operation='apply' and not(p_input ?& array['requestId','digest','confirmed']))
   or (p_operation='cancel' and not(p_input ?& array['requestId','digest','confirmed','reason']))
  then raise exception 'Invalid office request'; end if;
  request_id:=(p_input->>'requestId')::uuid;
  if exists(select 1 from public.clearance_office_precancellations c where c.request_id=request_id) then
   if p_input->'digest' is distinct from 'null'::jsonb or not exists(select 1 from public.clearance_office_precancellations c where c.request_id=request_id and c.actor=p_actor and c.council_id='fte-ssc' and c.term_id=p_term and c.template_id=p_template) then raise exception 'Office request conflict'; end if;
   return jsonb_build_object('requestId',request_id,'status','cancelled_before_prepare');
  end if;
  select * into req from public.clearance_office_requests r where r.request_id=request_id and r.actor=p_actor and r.council_id='fte-ssc' and r.term_id=p_term and r.template_id=p_template for update;
  if not found then
   if p_operation='inspect' then return 'null'::jsonb; end if;
   if p_operation='cancel' and p_input->'digest'='null'::jsonb then
    if exists(select 1 from public.clearance_office_requests r where r.request_id=request_id) then raise exception 'Office request conflict'; end if;
    why:=p_input->>'reason';
    if jsonb_typeof(p_input->'reason') is distinct from 'string' or length(why) not between 1 and 500 or why<>btrim(why) or why ~ '[[:cntrl:]]' then raise exception 'Cancellation reason required'; end if;
    insert into public.clearance_office_precancellations(request_id,actor,actor_epoch,council_id,term_id,template_id,reason) values(request_id,p_actor,epoch,'fte-ssc',p_term,p_template,why);
    return jsonb_build_object('requestId',request_id,'status','cancelled_before_prepare');
   end if;
   raise exception 'Original office request required';
  end if;
  if p_input->'digest'<>'null'::jsonb and req.digest is distinct from p_input->>'digest' then raise exception 'Office request conflict'; end if;
  if p_operation='inspect' or req.status<>'pending' then
   return jsonb_build_object('requestId',req.request_id,'digest',req.digest,'command',req.command,'preparedEpoch',req.actor_epoch,'status',req.status,'receipt',req.receipt);
  end if;
  if p_operation='cancel' then
   why:=p_input->>'reason';
   if jsonb_typeof(p_input->'reason') is distinct from 'string' or length(why) not between 1 and 500 or why<>btrim(why) or why ~ '[[:cntrl:]]' then raise exception 'Cancellation reason required'; end if;
   update public.clearance_office_requests r set status='cancelled' where r.request_id=request_id;
   insert into public.clearance_office_audit values(request_id,'cancelled',p_actor,epoch,why,jsonb_build_object('digest',req.digest,'command',req.command),clock_timestamp());
   return jsonb_build_object('requestId',req.request_id,'digest',req.digest,'command',req.command,'preparedEpoch',req.actor_epoch,'status','cancelled','receipt',null);
  end if;
  if req.actor_epoch<>epoch then raise exception 'Office request session changed; inspect and cancel'; end if;
  command:=req.command; expected:=command->'expected';
 end if;
 -- A prepared command never authorizes dispatch after current state changes.
 account_id:=(command->>'accountId')::uuid; role_name:=command->>'office';
 select * into account_row from public.admin_accounts where id=account_id and council_id='fte-ssc';
 if not found or to_jsonb(account_row.version) is distinct from expected->'accountVersion' or to_jsonb(account_row.session_epoch) is distinct from expected->'accountEpoch' then raise exception 'Office account changed'; end if;
 select * into sg from public.clearance_access_grants g where g.subject='officer:'||account_id::text and g.term_id=p_term and g.action='sign' and g.signoff_role=role_name;
 select * into rg from public.clearance_access_grants g where g.subject='officer:'||account_id::text and g.term_id=p_term and g.action='read';
 if coalesce(to_jsonb(sg.version),'null'::jsonb) is distinct from expected->'signVersion' or coalesce(to_jsonb(sg.active),'null'::jsonb) is distinct from expected->'signActive'
  or coalesce(to_jsonb(rg.version),'null'::jsonb) is distinct from expected->'readVersion' or coalesce(to_jsonb(rg.active),'null'::jsonb) is distinct from expected->'readActive'
 then raise exception 'Office permissions changed'; end if;
 if command->>'operation'='assign' then
  if not account_row.active or coalesce(account_row.password_hash ~ '^scrypt[$][a-f0-9]{32}[$][a-f0-9]{128}$',false) is not true or account_row.setup_token_hash is not null then raise exception 'A ready active officer account is required'; end if;
  if configuration='null'::jsonb or configuration->'generation' is distinct from expected->'configurationGeneration' or configuration->'digest' is distinct from expected->'configurationDigest'
   or not(configuration->'offices' ? role_name) then raise exception 'Configured office changed'; end if;
  if sg.active is true then raise exception 'Office assignment already active'; end if;
  if rg.active is not true and command->'grantReadAccess'<>'true'::jsonb then raise exception 'Explicit term read permission is required'; end if;
 else
  if command->'grantReadAccess' is distinct from 'false'::jsonb or sg.active is not true then raise exception 'An active office assignment is required'; end if;
 end if;
 if p_operation='prepare' then
  insert into public.clearance_office_requests(request_id,actor,actor_epoch,council_id,term_id,template_id,account_id,office,command,digest)
  values(request_id,p_actor,epoch,'fte-ssc',p_term,p_template,account_id,role_name,command,command_digest);
  return jsonb_build_object('requestId',request_id,'digest',command_digest,'command',command,'preparedEpoch',epoch,'status','pending','receipt',null);
 end if;
 before_grants:=jsonb_build_object('sign',case when sg.id is null then null else jsonb_build_object('active',sg.active,'version',sg.version) end,'read',case when rg.id is null then null else jsonb_build_object('active',rg.active,'version',rg.version) end);
 if sg.id is null then
  insert into public.clearance_access_grants(subject,term_id,action,signoff_role) values('officer:'||account_id::text,p_term,'sign',role_name) returning * into sg;
 else
  update public.clearance_access_grants g set active=(command->>'operation'='assign'),version=g.version+1 where g.id=sg.id and g.version<9007199254740991 returning * into strict sg;
 end if;
 if command->>'operation'='assign' and command->'grantReadAccess'='true'::jsonb and rg.active is not true then
  if rg.id is null then
   insert into public.clearance_access_grants(subject,term_id,action) values('officer:'||account_id::text,p_term,'read') returning * into rg;
  else
   update public.clearance_access_grants g set active=true,version=g.version+1 where g.id=rg.id and g.version<9007199254740991 returning * into strict rg;
  end if;
 end if;
 receipt:=jsonb_build_object('operation',command->>'operation','accountId',account_id,'office',role_name,'signVersion',sg.version,'readVersion',rg.version);
 insert into public.clearance_office_audit values(request_id,'committed',p_actor,epoch,command->>'reason',jsonb_build_object('digest',req.digest,'command',command,'before',before_grants,'receipt',receipt),clock_timestamp());
 update public.clearance_office_requests r set status='committed',receipt=receipt where r.request_id=request_id;
 return jsonb_build_object('requestId',request_id,'digest',req.digest,'command',command,'preparedEpoch',req.actor_epoch,'status','committed','receipt',receipt);
end $$;
revoke all on function public.clearance_office_administration(text,text,text,text,jsonb) from public,anon,authenticated,service_role,fte_clearance_runtime;
grant execute on function public.clearance_office_administration(text,text,text,text,jsonb) to fte_clearance_operator;

-- Operator validator follows below with exactly one additional allowed RPC.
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
 'public.clearance_roster_setup_read(text,text,bigint,uuid,text)'::regprocedure::oid,
 'public.clearance_office_administration(text,text,text,text,jsonb)'::regprocedure::oid];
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
commit;
