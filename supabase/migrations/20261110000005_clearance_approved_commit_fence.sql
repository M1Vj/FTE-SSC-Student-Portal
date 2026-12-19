-- INACTIVE / UNAPPLIED. No activation or grants. Same-connection transaction required.
begin;
-- Preserve source enumeration, but make every existing fingerprint/commit caller
-- pass through the new fence. The legacy enumerator stays owner-only.
alter function public.clearance_source_tokens(uuid,text) rename to clearance_source_tokens_legacy;
create function public.clearance_source_tokens(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; t public.clearance_template_versions; tokens jsonb;
  generation bigint; document jsonb; approval jsonb; roster_version bigint; identity_row jsonb; membership_row jsonb; proof jsonb; evidence_proof jsonb;
begin
  -- Lock order: auth/source tables, configuration tables, roster revision,
  -- roster tables, case. All locks persist to transaction end. Configuration
  -- writers lock auth before heads; roster writers lock auth before revision.
  -- SHARE table locks cover missing rows and privileged direct DML as well.
  perform public.clearance_source_tokens_legacy(p_case,p_actor);
  lock table public.clearance_configuration_heads,public.clearance_configuration_history in share mode;
  select revision into strict roster_version from public.clearance_roster_revision where singleton for share;
  lock table public.clearance_roster_identities,public.clearance_roster_memberships in share mode;
  -- Fresh verified session/epoch/read grant, without configure/import privileges.
  c:=public.clearance_fence_case(p_case,p_actor);
  tokens:=public.clearance_source_tokens_legacy(p_case,p_actor);
  select * into strict t from public.clearance_template_versions where template_id=c.template_id and term_id=c.term_id and revision=c.template_revision;
  select h.generation,v.state into generation,document from public.clearance_configuration_heads h
    join public.clearance_configuration_history v using(template_id,term_id,generation)
    where h.template_id=c.template_id and h.term_id=c.term_id;
  if not found or jsonb_typeof(document->'approvals') is distinct from 'array'
    or document->'active'->'revision' is distinct from to_jsonb(c.template_revision)
    or jsonb_typeof(document->'active'->'digest') is distinct from 'string'
    or document->'active'->>'digest' !~ '^[a-f0-9]{64}$'
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
  if (select count(*) from jsonb_array_elements(document->'approvals') a
      where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest')<>1
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
  select a into strict approval from jsonb_array_elements(document->'approvals') a
    where a->'revision'=document->'active'->'revision' and a->>'digest'=document->'active'->>'digest';
  if approval->'template' is distinct from t.definition
    or t.definition->>'id' is distinct from c.template_id
    or t.definition->>'termId' is distinct from c.term_id
    or t.definition->'revision' is distinct from to_jsonb(c.template_revision)
    or t.definition->'sourcePlan'->>'status' is distinct from 'approved'
    or jsonb_typeof(t.definition->'sourcePlan'->'reviewedStudentIds') is distinct from 'array'
    or not (t.definition->'sourcePlan'->'reviewedStudentIds' @> jsonb_build_array(c.student_id))
  then raise exception 'Approved clearance configuration changed. Reload and review.'; end if;
  select to_jsonb(i) into identity_row from public.clearance_roster_identities i where student_id=c.student_id;
  select to_jsonb(m) into membership_row from public.clearance_roster_memberships m where term_id=c.term_id and student_id=c.student_id;
  if identity_row is null or membership_row is null then raise exception 'Clearance roster changed. Reload and review.'; end if;
  proof:=jsonb_build_object('configurationGeneration',generation,'active',document->'active','approval',approval,
    'rosterRevision',roster_version,'identity',identity_row,'membership',membership_row);
  -- Existing evidence already binds the exact operational approved template.
  -- Broad CAS revisions and approval audit metadata must not invalidate durable
  -- signoffs when only an unrelated import or an unpublished draft changed.
  evidence_proof:=jsonb_build_object('identity',identity_row-'created_at','membership',membership_row-'created_at');
  return jsonb_build_object(
    'evidenceToken',encode(sha256(convert_to(jsonb_build_array(tokens->>'evidenceToken',evidence_proof)::text,'UTF8')),'hex'),
    'transactionToken',encode(sha256(convert_to(jsonb_build_array(tokens->>'transactionToken',proof)::text,'UTF8')),'hex'));
end $$;
-- Fixed, read-only RPC for the server transaction adapter. Call this, source reads,
-- and clearance_commit_case on one connection inside one explicit transaction.
create function public.clearance_read_atomic_case(p_case uuid,p_actor text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.clearance_cases; definition jsonb; tokens jsonb; grants jsonb;
begin
  tokens:=public.clearance_source_tokens(p_case,p_actor);
  select * into strict c from public.clearance_cases where id=p_case;
  select t.definition into strict definition from public.clearance_template_versions t
    where template_id=c.template_id and term_id=c.term_id and revision=c.template_revision;
  select coalesce(jsonb_agg(jsonb_build_object('subject',g.subject,'termId',g.term_id,'action',g.action,'role',g.signoff_role,'active',g.active) order by g.id),'[]'::jsonb)
    into grants from public.clearance_access_grants g where g.subject=p_actor and g.term_id=c.term_id;
  if c.state->'version' is distinct from to_jsonb(c.version)
    or c.state->'scope' is distinct from jsonb_build_object('templateId',c.template_id,'templateRevision',c.template_revision,'termId',c.term_id,'studentId',c.student_id)
  then raise exception 'Clearance state needs review.'; end if;
  return jsonb_build_object('caseId',c.id,'record',c.state,'template',definition,'grants',grants)||tokens;
end $$;
revoke all on function public.clearance_source_tokens_legacy(uuid,text),public.clearance_source_tokens(uuid,text),
  public.clearance_read_atomic_case(uuid,text) from public,anon,authenticated,service_role;
commit;
