-- Term directory details for new lists. Membership and all global identity/history rows remain intact.
begin;
-- Fail quickly instead of queueing live requests behind this change.
set local lock_timeout='5s';
create table public.clearance_roster_term_profiles (
 term_id text not null, student_id text not null, profile jsonb not null,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(term_id,student_id),
 foreign key(term_id,student_id) references public.clearance_roster_memberships(term_id,student_id) on delete cascade,
 check ((jsonb_typeof(profile)='object'
    and profile-array['name','program','year','archived']='{}'::jsonb
    and jsonb_typeof(profile->'archived')='boolean'
    and jsonb_typeof(profile->'name')='string' and length(profile->>'name') between 1 and 160
    and profile->>'name'=btrim(profile->>'name',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    and jsonb_typeof(profile->'program')='string' and length(profile->>'program')<=80
    and jsonb_typeof(profile->'year')='string' and length(profile->>'year')<=24
    and concat(profile->>'name',profile->>'program',profile->>'year') !~ '[[:cntrl:]]') is true)
);
alter table public.clearance_roster_term_profiles enable row level security;
revoke all on public.clearance_roster_term_profiles from public,anon,authenticated,service_role,fte_clearance_operator;

-- Same capture hooks as the tables registered by 20261203073739_admin_trash.
create trigger admin_trash_capture_delete before delete on public.clearance_roster_term_profiles
 for each row execute function admin_trash_private.capture_mutation();
create trigger admin_trash_capture_update after update on public.clearance_roster_term_profiles
 for each row execute function admin_trash_private.capture_mutation();

-- The existing apply RPC has checked the digest, retained rows, exact-ID proofs,
-- revision and grants under lock. Any failure here rolls back its receipt too.
create function public.clearance_apply_term_profiles() returns trigger
language plpgsql security invoker set search_path='' as $$
declare excluded_rows jsonb:=new.source_audit->'excludedRows';
begin
 -- Restore inserts a captured profile as its own row. Historical imports must
 -- not replay old edits over the restored profile or its original timestamp.
 if nullif(current_setting('fte.trash_restore',true),'') is not null and exists (
   select 1 from public.admin_trash where id::text=current_setting('fte.trash_restore',true)
     and kind='term' and status='restoring' and root_id=new.term_id
 ) then return new; end if;
 if exists (
   select 1 from jsonb_array_elements(new.source_audit->'retainedRows') with ordinality retained(item,position)
   left join jsonb_array_elements(new.attestations) with ordinality proof(value,position) using(position)
   where item ? 'profile' and (
    excluded_rows @> jsonb_build_array(item->'row')
    or upper(btrim(item#>>'{input,studentId}')) is distinct from
       proof.value->>'studentId'
   )
 ) then raise exception 'Invalid term profile linkage'; end if;
 insert into public.clearance_roster_term_profiles(term_id,student_id,profile)
 select new.term_id,upper(btrim(r#>>'{input,studentId}')),r->'profile'
 from jsonb_array_elements(new.source_audit->'retainedRows') r where r ? 'profile'
 on conflict(term_id,student_id) do update set profile=excluded.profile,updated_at=clock_timestamp();
 return new;
end $$;
revoke all on function public.clearance_apply_term_profiles() from public,anon,authenticated,service_role,fte_clearance_operator;
create trigger clearance_apply_term_profiles after insert on public.clearance_roster_import_audit
 for each row execute function public.clearance_apply_term_profiles();

-- Keep the guarded, bounded discovery and recovery implementation intact.
-- Unmodified clients keep legacy arrays and review rows. A profile-bearing
-- review is locked on legacy clients because they cannot show the full change.
-- Copy the current body instead of renaming it. Open connections cache the
-- function's OID in clearance_assert_operator_acl, so it must not change.
do $copy$ begin
 execute replace(pg_get_functiondef('public.clearance_roster_setup_read(text,text,bigint,uuid,text)'::regprocedure),
  'clearance_roster_setup_read','clearance_roster_read_base');
end $copy$;
revoke all on function public.clearance_roster_read_base(text,text,bigint,uuid,text) from public,anon,authenticated,service_role,fte_clearance_operator;
create or replace function public.clearance_roster_setup_read(p_actor text,p_scope text,p_epoch bigint,p_handle uuid,p_term text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; details jsonb; candidates jsonb; version bigint;
begin
 result:=public.clearance_roster_read_base(p_actor,p_scope,p_epoch,p_handle,p_term);
 -- The base RPC has checked the actor, session, recovery scope, term and grants.
 -- Return source positions only. Never expose identities scoped to other terms.
 if p_handle is null and nullif(current_setting('fte.roster_compare',true),'') is not null then
   candidates:=current_setting('fte.roster_compare')::jsonb;
   if jsonb_typeof(candidates)<>'array' or jsonb_array_length(candidates)>2000 then raise exception 'Invalid comparison'; end if;
   select revision into strict version from public.clearance_roster_revision where singleton for share;
   select coalesce(jsonb_agg(c->'row'),'[]'::jsonb) into details
     from jsonb_array_elements(candidates) c
     join public.clearance_roster_identities i on i.student_id=c->>'studentId'
     where not exists(select 1 from public.clearance_roster_memberships m where m.term_id=p_term and m.student_id=i.student_id)
       and lower(regexp_replace(btrim(normalize(c->>'name',NFKC),U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'[[:space:]]+',' ','g'))
        <> lower(regexp_replace(btrim(normalize(i.display_name,NFKC),U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'[[:space:]]+',' ','g'));
   return jsonb_build_object('revision',version,'conflicts',details);
 elsif p_handle is null and current_setting('fte.roster_profiles',true)='on' then
   select coalesce(jsonb_object_agg(student_id,profile),'{}'::jsonb) into details
     from public.clearance_roster_term_profiles where term_id=p_term;
   return jsonb_build_object('handles',result,'profiles',details);
 elsif result->>'status'='review' then
   -- The base read holds the journal lock. A concurrent claim must either
   -- finish first or observe the expired plan when it checks the digest.
   if current_setting('fte.roster_profiles',true)='on'
      and current_setting('fte.roster_abandon',true)=result->>'digest' then
     update public.clearance_roster_plans set expires_at=created_at+interval '1 microsecond'
       where id=(result#>>'{request,planId}')::uuid and actor=p_actor and term_id=p_term
         and payload_digest=result->>'digest' and expires_at>now();
     if not found then raise exception 'Review changed'; end if;
     return jsonb_build_object('status','expired','automaticRetryAllowed',false);
   end if;
   select jsonb_agg(case when r.value ? 'profile' then x.value||jsonb_build_object('profile',r.value->'profile')
     ||case when r.value->'sameStudent'='true'::jsonb then jsonb_build_object('name',r.value#>>'{profile,name}') else '{}'::jsonb end
     else x.value end order by x.ordinality)
   into details from public.clearance_roster_plans d
   cross join lateral jsonb_array_elements(d.payload_text::jsonb#>'{sourceAudit,retainedRows}') with ordinality r
   join jsonb_array_elements(result->'rows') with ordinality x using(ordinality)
   where d.id=(result#>>'{request,planId}')::uuid and d.actor=p_actor and d.term_id=p_term and d.payload_digest=result->>'digest';
   if jsonb_array_length(details) is distinct from jsonb_array_length(result->'rows') then raise exception 'Invalid roster details'; end if;
   if current_setting('fte.roster_profiles',true) is distinct from 'on'
      and exists(select 1 from jsonb_array_elements(details) entry where entry ? 'profile') then
     return jsonb_build_object('handle',p_handle,'status','pending','automaticRetryAllowed',false,
      'receipt',jsonb_build_object('status','unknown','automaticRetryAllowed',false));
   end if;
   return jsonb_set(result,'{rows}',details);
 end if;
 return result;
end $$;
revoke all on function public.clearance_roster_setup_read(text,text,bigint,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.clearance_roster_setup_read(text,text,bigint,uuid,text) to fte_clearance_operator;
-- Only a reviewed, reasoned decision may bind a different term display name.
-- Do the substitution inside the database. The verified name never needs to
-- travel to the application, even during staging. The apply RPC remains intact.
create or replace function public.clearance_roster_setup_stage(p_actor text,p_scope text,p_epoch bigint,p_handle uuid,p_payload text,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare document jsonb; stage_id uuid; application_id uuid; retained jsonb; proposed jsonb; bound integer; decisions integer;
begin
 if p_payload is null or octet_length(p_payload) not between 2 and 2097152
    or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from p_digest then raise exception 'Invalid roster draft'; end if;
 document:=p_payload::jsonb; stage_id:=(document->>'requestId')::uuid; application_id:=gen_random_uuid();
 if p_handle is null or stage_id is null then raise exception 'Invalid roster reference'; end if;
 perform public.clearance_roster_journal(p_actor,p_scope,p_epoch,'insert',jsonb_build_object('handle',p_handle,'actor',p_actor,'sessionScope',p_scope,'epoch',p_epoch,
 'termId',document->>'termId','stageId',stage_id,'applicationId',application_id,'application',null));
 select count(*) into decisions from jsonb_array_elements(document#>'{sourceAudit,decisions}') d where d->>'action'='same_student';
 if decisions>0 then
   perform public.clearance_assert_roster_plan_access(p_actor,document->>'termId');
   if current_setting('fte.roster_profiles',true) is distinct from 'on' then raise exception 'Profile support required'; end if;
   with approved as (
     select r.value->'row' as source_row,i.student_id,i.display_name
     from jsonb_array_elements(document#>'{sourceAudit,retainedRows}') r
     join jsonb_array_elements(document#>'{sourceAudit,decisions}') d on d->'row'=r.value->'row'
     join public.clearance_roster_identities i on i.student_id=upper(r.value#>>'{input,studentId}')
     where d->>'action'='same_student' and d->>'actor'=p_actor and length(btrim(d->>'reason')) between 1 and 500
       and length(btrim(d->>'evidenceReference')) between 1 and 200
       and r.value->'sameStudent'='true'::jsonb and r.value#>>'{profile,name}'=r.value#>>'{input,name}'
       and not exists(select 1 from public.clearance_roster_memberships m where m.term_id=document->>'termId' and m.student_id=i.student_id)
   )
   select jsonb_agg(case when a.student_id is null then t.value else jsonb_set(t.value,'{input,name}',to_jsonb(a.display_name)) end order by t.ordinality),
     count(a.student_id) into retained,bound
   from jsonb_array_elements(document#>'{sourceAudit,retainedRows}') with ordinality t
   left join approved a on a.source_row=t.value->'row';
   if bound<>decisions then raise exception 'Review the student ID again'; end if;
   select jsonb_agg(case when r.value is null then i.value else jsonb_set(i.value,'{name}',r.value#>'{input,name}') end order by i.ordinality)
    into proposed from jsonb_array_elements(document#>'{plan,identities}') with ordinality i
    left join jsonb_array_elements(retained) r on r.value->'sameStudent'='true'::jsonb and upper(r.value#>>'{input,studentId}')=i.value->>'studentId';
   document:=jsonb_set(document,'{sourceAudit,retainedRows}',retained);
   document:=jsonb_set(document,'{plan,retainedRows}',(select jsonb_agg(value->'input' order by ordinality) from jsonb_array_elements(retained) with ordinality));
   document:=jsonb_set(document,'{plan,identities}',proposed);
   document:=jsonb_set(document,'{plan,digest}',to_jsonb(encode(sha256(convert_to(((document->'plan')-'digest')::text,'UTF8')),'hex')));
   p_payload:=document::text;
   p_digest:=encode(sha256(convert_to(p_payload,'UTF8')),'hex');
 end if;
 perform public.clearance_stage_roster_plan(p_actor,document->>'termId',stage_id::text,p_payload,p_digest);
 return public.clearance_roster_setup_read(p_actor,p_scope,p_epoch,p_handle,document->>'termId');
end $$;

-- An acknowledged draft embeds the verified name for the locked comparison.
-- The generic plan reader cannot project a safe view without breaking its
-- digest. Keep it private to the journal-backed review path instead.
create or replace function public.clearance_recover_roster_plan(p_actor text,p_term text,p_request text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.clearance_roster_plans;
begin
  perform public.clearance_assert_roster_plan_access(p_actor,p_term);
  select * into saved from public.clearance_roster_plans where actor=p_actor and term_id=p_term and request_id=p_request;
  if not found then return jsonb_build_object('status','not_found','automaticRetryAllowed',false); end if;
  if saved.expires_at<=now() then return jsonb_build_object('status','expired','automaticRetryAllowed',false); end if;
  if (saved.payload_text::jsonb#>'{sourceAudit,decisions}') @> '[{"action":"same_student"}]'::jsonb
    then raise exception 'Use the scoped roster review'; end if;
  return jsonb_build_object('status','stored','mode','draft_only','planId',saved.id,'digest',saved.payload_digest,
    'payloadText',saved.payload_text,'expiresAt',saved.expires_at,'automaticRetryAllowed',false);
end $$;

-- New attendance and payment lists consume this projection. Existing copies
-- and the clearance ledger retain their historical names.
create or replace function public.admin_read_settings_roster(p_term_id text,p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
 with directory as (
   select membership.student_id,coalesce(details.profile->>'name',identity.display_name) as display_name,
     coalesce((details.profile->>'archived')::boolean,false) as archived,
     greatest(membership.created_at,details.updated_at) as changed_at
   from public.clearance_roster_memberships membership
   join public.clearance_roster_identities identity using(student_id)
   left join public.clearance_roster_term_profiles details using(term_id,student_id)
   where membership.term_id=p_term_id
 )
 select jsonb_build_object(
   'count',count(*) filter(where not archived),
   'updatedAt',max(changed_at),
   'rows',coalesce((select jsonb_agg(jsonb_build_object('studentId',student_id,'name',display_name) order by student_id)
     from (select student_id,display_name from directory where not archived order by student_id
           limit greatest(0,least(coalesce(p_limit,0),3000))) selected),'[]'::jsonb)
 ) from directory;
$$;
revoke all on function public.admin_read_settings_roster(text, integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_read_settings_roster(text, integer) to service_role;
commit;
