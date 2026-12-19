-- Table/column and routine name access also requires schema USAGE.
-- Managed provider schemas can retain PUBLIC object grants without exposing
-- those objects to dedicated clearance identities. Check both identities and
-- keep ownership, membership, catalog, schema CREATE and reviewed RPC checks.
-- Replacing the bodies preserves existing owners and EXECUTE ACLs.
-- Sequence OID calls can bypass schema name resolution; retain strict sequence
-- privilege checks regardless of schema USAGE.
begin;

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
 'public.clearance_roster_setup_read(text,text,bigint,uuid,text)'::regprocedure::oid];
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
