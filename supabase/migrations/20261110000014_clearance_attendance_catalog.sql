-- INACTIVE / UNAPPLIED. Repairs the operator source catalog only.
-- Migration 20261025000001 stores linkage in public_event_id and strips its
-- JSON copy. The attendance store also keeps id/revision in columns, not data.
-- Apply only after the approved live migration review; no access expansion,
-- automatic policy approval, source inference, or clearance decision is added.
begin;
create or replace function public.clearance_operator_context(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare term_row public.academic_terms; rev bigint; result jsonb; grants jsonb; identities jsonb; memberships jsonb; payments jsonb; attendance jsonb;
begin
 if p_actor !~ '^officer:[a-f0-9-]{36}$' or p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) then raise exception 'Operator scope required'; end if;
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 -- Match operational ordering: auth/source, configuration, roster. Serialize
 -- operator setup before configuration head updates; no nested pool checkout.
 lock table public.academic_terms,public.council_payables,public.event_attendance_events,public.events in share mode;
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share row exclusive mode;
 select revision into strict rev from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select * into strict term_row from public.academic_terms where id=p_term and council_id='fte-ssc';
 if (select count(*) from public.clearance_roster_memberships where term_id=p_term)>5000 then raise exception 'Operator roster requires bounded scope'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('subject',subject,'termId',term_id,'action',action,'role',signoff_role,'active',active) order by id),'[]'::jsonb) into grants from public.clearance_access_grants where subject=p_actor and term_id=p_term;
 select coalesce(jsonb_agg(jsonb_build_object('studentId',i.student_id,'name',i.display_name) order by i.student_id),'[]'::jsonb) into identities from public.clearance_roster_identities i join public.clearance_roster_memberships m using(student_id) where m.term_id=p_term;
 select coalesce(jsonb_agg(jsonb_build_object('termId',term_id,'studentId',student_id) order by student_id),'[]'::jsonb) into memberships from public.clearance_roster_memberships where term_id=p_term;
 if jsonb_array_length(identities)<>jsonb_array_length(memberships) then raise exception 'Roster identity missing'; end if;
 -- No term inference from dates/names. Unmapped or variable-price sources are
 -- deliberately unavailable for automatic policy approval.
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',config->>'title','version',version,'chargeCents',(config->>'priceCents')::bigint) order by id),'[]'::jsonb) into payments
 from public.council_payables where config->>'councilId'='fte-ssc' and config->>'termId'=p_term
 and config->>'id'=id::text and config->'version'=to_jsonb(version) and config->>'pricing'='fixed' and jsonb_typeof(config->'priceCents')='number'
 and case when config->>'priceCents' ~ '^[0-9]{1,9}$' then (config->>'priceCents')::bigint between 1 and 100000000 else false end
 and jsonb_typeof(config->'title')='string' and length(config->>'title') between 1 and 200;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.data->>'title','revision',a.revision) order by a.id),'[]'::jsonb) into attendance
 from public.event_attendance_events a join public.events e on e.id=a.public_event_id
 where e.council_id='fte-ssc' and e.term_id=p_term and jsonb_typeof(a.data->'title')='string' and length(a.data->>'title') between 1 and 200;
 if jsonb_array_length(payments)>100 or jsonb_array_length(attendance)>100 then raise exception 'Operator source catalog requires bounded scope'; end if;
 result:=jsonb_build_object('actor',p_actor,'term',jsonb_build_object('id',p_term,'label',term_row.name||' AY '||term_row.academic_year),'templateId',p_template,'grants',grants,'roster',jsonb_build_object('revision',rev,'identities',identities,'memberships',memberships),'sources',jsonb_build_object('payments',payments,'attendance',attendance));
 if octet_length(result::text)>2097152 then raise exception 'Operator context too large'; end if;
 return result||jsonb_build_object('proof',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
end $$;
revoke all on function public.clearance_operator_context(text,text,text) from public,anon,authenticated,service_role;
commit;
