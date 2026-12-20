begin;
create or replace function public.clearance_roster_setup_read(p_actor text,p_scope text,p_epoch bigint,p_handle uuid,p_term text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare journal jsonb; draft public.clearance_roster_plans; document jsonb; rows jsonb; receipt jsonb;
  claims jsonb; handles jsonb; invalid_claim boolean; receipt_conflict boolean; plan_consumed boolean;
  has_claim boolean; valid_claim boolean;
begin
 -- Keep discovery on the existing operator allowlist. Non-null handles retain
 -- the original single-draft review and recovery behavior.
 if p_handle is null then
   claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
   if p_term is null or claims->>'clearance_term' is distinct from p_term
     or p_scope is null or p_scope !~ '^[A-Za-z0-9_-]{8,200}$'
     or claims->>'clearance_recovery_scope' is distinct from p_scope
     or p_epoch is null or public.clearance_assert_operator_session(p_actor) is distinct from p_epoch
   then raise exception 'Journal access required'; end if;
   perform public.clearance_assert_roster_plan_access(p_actor,p_term);

   -- Use only scalar plan metadata. A valid claimed draft stays pending after
   -- plan expiry until an exact saved-plan receipt exists, an unclaimed draft
   -- with an exact saved-plan receipt is excluded as applied, and corrupt JSON
   -- null, malformed non-null claims, request conflicts, and contradictory
   -- consumption of the saved plan (before or after expiry) fail closed. Never
   -- lock discovery rows.
   select
     coalesce(jsonb_agg(x.handle order by x.handle),'[]'::jsonb),
     coalesce(bool_or(x.invalid_claim),false),
     coalesce(bool_or(x.conflict),false),
     coalesce(bool_or(x.consumed_plan),false)
   into handles,invalid_claim,receipt_conflict,plan_consumed
   from (
     select
       j.handle,
       (j.application is not null and not v.valid_claim) as invalid_claim,
       (a.request_id is not null) as conflict,
       (b.plan_id is not null) as consumed_plan
     from public.clearance_roster_recovery_journal j
     join public.clearance_roster_plans p
       on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text
     left join public.clearance_roster_import_receipts a
       on a.actor=j.actor and a.term_id=j.term_id and a.request_id=j.application_id::text
     left join public.clearance_roster_import_receipts b
       on b.plan_id=p.id
     cross join lateral (
       select
         case when jsonb_typeof(j.application)='object' then
           coalesce(
             (j.application - array['termId','requestId','planId','digest'])='{}'::jsonb
             and jsonb_typeof(j.application->'termId')='string'
             and j.application->>'termId'=j.term_id
             and jsonb_typeof(j.application->'requestId')='string'
             and j.application->>'requestId'=j.application_id::text
             and jsonb_typeof(j.application->'planId')='string'
             and j.application->>'planId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
             and jsonb_typeof(j.application->'digest')='string'
             and j.application->>'digest' ~ '^[a-f0-9]{64}$',
             false)
         else false end as valid_claim
     ) v
     where j.actor=p_actor and j.session_scope=p_scope and j.epoch=p_epoch and j.term_id=p_term
       and (j.application is not null or p.expires_at>now() or b.plan_id is not null)
       and not coalesce(
         (j.application is null or v.valid_claim)
         and a.plan_id=p.id and a.payload_digest=p.payload_digest,
         false)
     order by j.handle
     limit 5000
   ) x;
   -- Fail closed on corrupt claims, receipt conflicts, consumed plans, or overflow;
   -- never return a partial list that could hide an unresolved operation from the browser.
   if invalid_claim then raise exception 'Invalid application claim'; end if;
   if receipt_conflict then raise exception 'Roster request conflict'; end if;
   if plan_consumed then raise exception 'Roster plan already consumed'; end if;
   if jsonb_array_length(handles)>=5000 then raise exception 'Roster discovery exceeds limit'; end if;
   return handles;
 end if;
 journal:=public.clearance_roster_journal(p_actor,p_scope,p_epoch,'read',jsonb_build_object('handle',p_handle));
 if journal is null or journal='null'::jsonb or journal->>'termId' is distinct from p_term then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
 select * into draft from public.clearance_roster_plans where actor=p_actor and term_id=journal->>'termId' and request_id=journal->>'stageId';
 if not found then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
 -- Read scalar claim metadata on the already-locked journal row so persisted
 -- JSON null and malformed non-null claims fail closed identically to discovery.
 select
   j.application is not null,
   case when jsonb_typeof(j.application)='object' then
     coalesce(
       (j.application - array['termId','requestId','planId','digest'])='{}'::jsonb
       and jsonb_typeof(j.application->'termId')='string'
       and j.application->>'termId'=j.term_id
       and jsonb_typeof(j.application->'requestId')='string'
       and j.application->>'requestId'=j.application_id::text
       and jsonb_typeof(j.application->'planId')='string'
       and j.application->>'planId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
       and jsonb_typeof(j.application->'digest')='string'
       and j.application->>'digest' ~ '^[a-f0-9]{64}$',
       false)
   else false end
 into has_claim,valid_claim
 from public.clearance_roster_recovery_journal j
 where j.handle=p_handle and j.actor=p_actor and j.session_scope=p_scope
   and j.epoch is not distinct from p_epoch and j.term_id=p_term;
 if not found then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
 if has_claim then
   if not valid_claim then raise exception 'Invalid application claim'; end if;
   receipt:=public.clearance_recover_roster_import(p_actor,journal->>'termId',journal->>'applicationId',draft.id,draft.payload_digest);
   if receipt->>'status' is distinct from 'applied'
     and exists(select 1 from public.clearance_roster_import_receipts where plan_id=draft.id)
   then raise exception 'Roster plan already consumed'; end if;
   return jsonb_build_object('status',case when receipt->>'status'='applied' then 'applied' else 'pending' end,'handle',p_handle,'receipt',receipt,'automaticRetryAllowed',false);
 end if;
 if exists(
   select 1 from public.clearance_roster_import_receipts
   where actor=p_actor and term_id=p_term and request_id=journal->>'applicationId'
     and plan_id=draft.id and payload_digest=draft.payload_digest
 ) then
   receipt:=public.clearance_recover_roster_import(p_actor,journal->>'termId',journal->>'applicationId',draft.id,draft.payload_digest);
   if receipt->>'status'='applied' then
     return jsonb_build_object('status','applied','handle',p_handle,'receipt',receipt,'automaticRetryAllowed',false);
   end if;
 end if;
 if exists(select 1 from public.clearance_roster_import_receipts where plan_id=draft.id) then
   if exists(select 1 from public.clearance_roster_import_receipts where actor=p_actor and term_id=p_term and request_id=journal->>'applicationId')
   then raise exception 'Roster request conflict'; end if;
   raise exception 'Roster plan already consumed';
 end if;
 if draft.expires_at<=now() then return jsonb_build_object('status','expired','automaticRetryAllowed',false); end if;
 if exists(select 1 from public.clearance_roster_import_receipts where actor=p_actor and term_id=p_term and request_id=journal->>'applicationId')
 then raise exception 'Roster request conflict'; end if;
 document:=draft.payload_text::jsonb;
 if jsonb_typeof(document#>'{sourceAudit,retainedRows}') is distinct from 'array' or jsonb_array_length(document#>'{sourceAudit,retainedRows}') not between 1 and 5000 then raise exception 'Roster review unavailable'; end if;
 select jsonb_agg(jsonb_build_object('sourceRow',(x.value->>'row')::integer,'studentId',upper(btrim(x.value#>>'{input,studentId}')),'name',btrim(x.value#>>'{input,name}')) order by x.ordinality)
 into rows from jsonb_array_elements(document#>'{sourceAudit,retainedRows}') with ordinality x;
 return jsonb_build_object('status','review','handle',p_handle,'digest',draft.payload_digest,'expiresAt',draft.expires_at,'rows',rows,
 'newIdentities',jsonb_array_length(document#>'{plan,identities}'),'newMemberships',jsonb_array_length(document#>'{plan,memberships}'),
 'journal',journal,'request',jsonb_build_object('termId',journal->>'termId','requestId',journal->>'applicationId','planId',draft.id,'digest',draft.payload_digest));
end $$;
create index if not exists clearance_roster_recovery_discovery_scope
  on public.clearance_roster_recovery_journal(actor,session_scope,epoch,term_id,handle);
commit;
