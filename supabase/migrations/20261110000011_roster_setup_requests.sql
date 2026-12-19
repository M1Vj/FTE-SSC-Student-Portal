-- REVIEW ONLY. No runtime grants. Explicit operator access approval required.
begin;
create function public.clearance_roster_setup_read(p_actor text,p_scope text,p_epoch bigint,p_handle uuid,p_term text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare journal jsonb; draft public.clearance_roster_plans; document jsonb; rows jsonb; receipt jsonb;
begin
 journal:=public.clearance_roster_journal(p_actor,p_scope,p_epoch,'read',jsonb_build_object('handle',p_handle));
 if journal is null or journal='null'::jsonb or journal->>'termId' is distinct from p_term then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
 select * into draft from public.clearance_roster_plans where actor=p_actor and term_id=journal->>'termId' and request_id=journal->>'stageId';
 if not found then return jsonb_build_object('status','unknown','automaticRetryAllowed',false); end if;
 if journal->'application'<>'null'::jsonb then
   receipt:=public.clearance_recover_roster_import(p_actor,journal->>'termId',journal->>'applicationId',draft.id,draft.payload_digest);
   return jsonb_build_object('status',case when receipt->>'status'='applied' then 'applied' else 'pending' end,'handle',p_handle,'receipt',receipt,'automaticRetryAllowed',false);
 end if;
 if draft.expires_at<=now() then return jsonb_build_object('status','expired','automaticRetryAllowed',false); end if;
 document:=draft.payload_text::jsonb;
 if jsonb_typeof(document#>'{sourceAudit,retainedRows}') is distinct from 'array' or jsonb_array_length(document#>'{sourceAudit,retainedRows}') not between 1 and 5000 then raise exception 'Roster review unavailable'; end if;
 select jsonb_agg(jsonb_build_object('sourceRow',(x.value->>'row')::integer,'studentId',upper(btrim(x.value#>>'{input,studentId}')),'name',btrim(x.value#>>'{input,name}')) order by x.ordinality)
 into rows from jsonb_array_elements(document#>'{sourceAudit,retainedRows}') with ordinality x;
 return jsonb_build_object('status','review','handle',p_handle,'digest',draft.payload_digest,'expiresAt',draft.expires_at,'rows',rows,
 'newIdentities',jsonb_array_length(document#>'{plan,identities}'),'newMemberships',jsonb_array_length(document#>'{plan,memberships}'),
 'journal',journal,'request',jsonb_build_object('termId',journal->>'termId','requestId',journal->>'applicationId','planId',draft.id,'digest',draft.payload_digest));
end $$;
create function public.clearance_roster_setup_stage(p_actor text,p_scope text,p_epoch bigint,p_handle uuid,p_payload text,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare document jsonb; stage_id uuid; application_id uuid;
begin
 if p_payload is null or octet_length(p_payload) not between 2 and 2097152 then raise exception 'Invalid roster draft'; end if;
 document:=p_payload::jsonb; stage_id:=(document->>'requestId')::uuid; application_id:=gen_random_uuid();
 if p_handle is null or stage_id is null then raise exception 'Invalid roster reference'; end if;
 perform public.clearance_roster_journal(p_actor,p_scope,p_epoch,'insert',jsonb_build_object('handle',p_handle,'actor',p_actor,'sessionScope',p_scope,'epoch',p_epoch,
 'termId',document->>'termId','stageId',stage_id,'applicationId',application_id,'application',null));
 perform public.clearance_stage_roster_plan(p_actor,document->>'termId',stage_id::text,p_payload,p_digest);
 return public.clearance_roster_setup_read(p_actor,p_scope,p_epoch,p_handle,document->>'termId');
end $$;
revoke all on function public.clearance_roster_setup_read(text,text,bigint,uuid,text), public.clearance_roster_setup_stage(text,text,bigint,uuid,text,text) from public,anon,authenticated,service_role;
commit;
