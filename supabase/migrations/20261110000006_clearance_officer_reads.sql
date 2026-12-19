-- Inactive/unapplied. No runtime or table grants. Trusted transaction-local claims only.
begin;
create function public.clearance_read_officer_context(p_actor text,p_term text,p_template text,p_revision bigint,p_operation text,p_case uuid default null,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb; definition jsonb; document jsonb; approval jsonb; roster_revision bigint; result jsonb;
begin
 claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
 if p_actor is null or p_actor !~ '^officer:[a-f0-9-]{36}$'
   or claims->>'role' is distinct from 'authenticated'
   or claims->>'sub' is distinct from p_actor or claims->>'clearance_subject' is distinct from p_actor
   or jsonb_typeof(claims->'clearance_session_epoch') is distinct from 'string'
   or p_term is null or length(p_term) not between 1 and 200
   or p_template is null or length(p_template) not between 1 and 200
   or p_revision is null or p_revision not between 1 and 9007199254740991
   or p_operation is null or p_operation not in ('inputs','cases','student','grants')
 then raise exception 'Clearance access is required.'; end if;
 lock table public.admin_accounts,public.clearance_access_grants in share mode;
 if not exists(select 1 from public.admin_accounts a where 'officer:'||a.id::text=p_actor
   and a.council_id='fte-ssc' and a.active and a.session_epoch::text=claims->>'clearance_session_epoch')
   or not exists(select 1 from public.clearance_access_grants g where g.subject=p_actor and g.term_id=p_term and g.action='read' and g.active)
 then raise exception 'Clearance access is required.'; end if;
 lock table public.clearance_configuration_heads,public.clearance_configuration_history in share mode;
 select revision into strict roster_revision from public.clearance_roster_revision where singleton for share;
 lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
 select t.definition into strict definition from public.clearance_template_versions t
 where t.template_id=p_template and t.term_id=p_term and t.revision=p_revision;
 select v.state into strict document from public.clearance_configuration_heads h
 join public.clearance_configuration_history v using(template_id,term_id,generation)
 where h.template_id=p_template and h.term_id=p_term;
 if document->'active'->'revision' is distinct from to_jsonb(p_revision)
 or jsonb_typeof(document->'active'->'digest') is distinct from 'string'
 or document->'active'->>'digest' !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(document->'approvals') is distinct from 'array'
 or definition->'sourcePlan'->>'status' is distinct from 'approved'
 or jsonb_typeof(definition->'sourcePlan'->'reviewedStudentIds') is distinct from 'array'
 then raise exception 'Approved clearance configuration unavailable.'; end if;
 if (select count(*) from jsonb_array_elements(document->'approvals') a where a->'revision'=to_jsonb(p_revision) and a->>'digest'=document->'active'->>'digest')<>1
 then raise exception 'Approved clearance configuration unavailable.'; end if;
 select a into strict approval from jsonb_array_elements(document->'approvals') a where a->'revision'=to_jsonb(p_revision) and a->>'digest'=document->'active'->>'digest';
 if approval->'template' is distinct from definition or jsonb_array_length(definition->'sourcePlan'->'reviewedStudentIds')>1000
 then raise exception 'Approved clearance configuration unavailable.'; end if;
 if p_operation='grants' then
   if p_case is not null or p_after is not null then raise exception 'Invalid read scope.'; end if;
   return coalesce((select jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id) from public.clearance_access_grants g where g.subject=p_actor and g.term_id=p_term),'[]'::jsonb);
 elsif p_operation='inputs' then
   if p_after is not null then raise exception 'Invalid read scope.'; end if;
   return jsonb_build_object('configuration',jsonb_build_object('active',document->'active','approval',approval),
    'roster',jsonb_build_object('revision',roster_revision,
      'identities',coalesce((select jsonb_agg(jsonb_build_object('studentId',i.student_id,'name',i.display_name) order by i.student_id)
        from public.clearance_roster_identities i join public.clearance_roster_memberships m using(student_id)
        where m.term_id=p_term and (p_case is null or exists(select 1 from public.clearance_cases c where c.id=p_case and c.student_id=i.student_id and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision)) and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(i.student_id)),'[]'::jsonb),
      'memberships',coalesce((select jsonb_agg(jsonb_build_object('studentId',m.student_id,'termId',m.term_id) order by m.student_id)
        from public.clearance_roster_memberships m where m.term_id=p_term
        and (p_case is null or exists(select 1 from public.clearance_cases c where c.id=p_case and c.student_id=m.student_id and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision))
        and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(m.student_id)),'[]'::jsonb)));
 elsif p_operation='cases' then
   if p_case is not null then raise exception 'Invalid read scope.'; end if;
   select coalesce(jsonb_agg(q.id order by q.id),'[]'::jsonb) into result from (
     select c.id from public.clearance_cases c join public.clearance_roster_memberships m on m.term_id=c.term_id and m.student_id=c.student_id
     join public.clearance_roster_identities i on i.student_id=c.student_id
     where c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision
       and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id)
       and (p_after is null or c.id>p_after) order by c.id limit 26
   ) q; return result;
 else
   if p_case is null or p_after is not null then raise exception 'Invalid read scope.'; end if;
   select jsonb_build_object('studentId',i.student_id,'name',i.display_name,'program','','year','') into result
    from public.clearance_cases c join public.clearance_roster_memberships m on m.term_id=c.term_id and m.student_id=c.student_id
    join public.clearance_roster_identities i on i.student_id=c.student_id
    where c.id=p_case and c.term_id=p_term and c.template_id=p_template and c.template_revision=p_revision
    and definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id);
   if result is null then raise exception 'Clearance access is required.'; end if;
   return result;
 end if;
end $$;
revoke all on function public.clearance_read_officer_context(text,text,text,bigint,text,uuid,uuid) from public,anon,authenticated,service_role;
commit;
