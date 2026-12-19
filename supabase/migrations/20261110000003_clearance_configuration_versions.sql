-- INACTIVE / UNAPPLIED. No EXECUTE or table grants; not an activation migration.
begin;
create table public.clearance_configuration_heads (
 template_id text not null, term_id text not null, generation bigint not null default 0,
 primary key(template_id,term_id), check(generation>=0)
);
create table public.clearance_configuration_history (
 template_id text not null, term_id text not null, generation bigint not null,
 state jsonb not null, actor text not null, created_at timestamptz not null default now(),
 primary key(template_id,term_id,generation),
 foreign key(template_id,term_id) references public.clearance_configuration_heads(template_id,term_id),
 check(generation>0), check(jsonb_typeof(state)='object')
);
alter table public.clearance_configuration_heads enable row level security;
alter table public.clearance_configuration_history enable row level security;
revoke all on public.clearance_configuration_heads,public.clearance_configuration_history from public,anon,authenticated,service_role;
create function public.clearance_configuration_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Configuration history is immutable'; end $$;
create trigger clearance_configuration_no_mutation before update or delete on public.clearance_configuration_history for each row execute function public.clearance_configuration_immutable();
create trigger clearance_configuration_no_truncate before truncate on public.clearance_configuration_history for each statement execute function public.clearance_configuration_immutable();

create function public.clearance_configuration_lock(p_actor text,p_term text,p_template text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g bigint; document jsonb;
begin
 perform public.clearance_assert_roster_plan_access(p_actor,p_term);
 if p_template is null or length(p_template) not between 1 and 200 or p_template<>btrim(p_template) or p_template ~ '[[:cntrl:]]' then raise exception 'Invalid template scope'; end if;
 insert into public.clearance_configuration_heads(template_id,term_id) values(p_template,p_term) on conflict do nothing;
 select generation into strict g from public.clearance_configuration_heads where template_id=p_template and term_id=p_term for update;
 select state into document from public.clearance_configuration_history where template_id=p_template and term_id=p_term and generation=g;
 return jsonb_build_object('generation',g,'state',coalesce(document,'{"versions":[],"approvals":[],"active":null,"audit":[]}'::jsonb));
end $$;

create function public.clearance_configuration_save(p_actor text,p_term text,p_template text,p_generation bigint,p_state jsonb,p_payload text)
returns bigint language plpgsql security definer set search_path='' as $$
declare locked jsonb; previous jsonb; v integer; a integer; n integer; event jsonb; entry jsonb; next_generation bigint;
begin
 locked:=public.clearance_configuration_lock(p_actor,p_term,p_template);
 if (locked->>'generation')::bigint is distinct from p_generation then raise exception 'Configuration generation conflict'; end if;
 previous:=locked->'state';
 if p_payload is not null and octet_length(p_payload)>2097152 then raise exception 'Payload too large'; end if;
 if jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>2097152
 or jsonb_typeof(p_state->'versions') is distinct from 'array' or jsonb_typeof(p_state->'approvals') is distinct from 'array' or jsonb_typeof(p_state->'audit') is distinct from 'array'
 then raise exception 'Invalid configuration state'; end if;
 v:=jsonb_array_length(previous->'versions'); a:=jsonb_array_length(previous->'approvals'); n:=jsonb_array_length(previous->'audit');
 if jsonb_array_length(p_state->'audit')<>n+1 then raise exception 'Exactly one audit event required'; end if;
 for i in 0..n-1 loop
  if p_state->'audit'->i is distinct from previous->'audit'->i then raise exception 'Audit history is immutable'; end if;
 end loop;
 for i in 0..v-1 loop
  if p_state->'versions'->i is distinct from previous->'versions'->i then raise exception 'Draft history is immutable'; end if;
 end loop;
 for i in 0..a-1 loop
  if p_state->'approvals'->i is distinct from previous->'approvals'->i then raise exception 'Approval history is immutable'; end if;
 end loop;
 event:=p_state->'audit'->n;
 if event->>'actor' is distinct from p_actor or event->>'digest' !~ '^[a-f0-9]{64}$' or event->>'digest' is null then raise exception 'Invalid audit actor/digest'; end if;
 if event->>'action'='stage' then
  entry:=p_state->'versions'->v;
  if p_payload is null or p_payload::jsonb is distinct from entry->'draft' or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from entry->>'digest' then raise exception 'Draft digest mismatch'; end if;
  if jsonb_array_length(p_state->'versions')<>v+1 or jsonb_array_length(p_state->'approvals')<>a or p_state->'active' is distinct from previous->'active'
   or (entry->>'revision')::integer is distinct from v+1 or entry->>'actor' is distinct from p_actor
   or entry->>'digest' is distinct from event->>'digest' or entry->'revision' is distinct from event->'revision'
   or entry->'draft'->'template'->>'id' is distinct from p_template or entry->'draft'->'template'->>'termId' is distinct from p_term
   or entry->'draft'->'template'->'revision' is distinct from entry->'revision'
   or entry->'draft'->'template'->'sourcePlan'->>'status' is distinct from 'draft'
   or entry->'draft'->'publishable' is distinct from 'false'::jsonb
  then raise exception 'Invalid staged version'; end if;
 elsif event->>'action'='approve' then
  entry:=p_state->'approvals'->a;
  if v<1 then raise exception 'A staged version is required'; end if;
  if p_payload is null or p_payload::jsonb is distinct from entry->'template' or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from entry->>'digest' then raise exception 'Approval digest mismatch'; end if;
  if jsonb_array_length(p_state->'versions')<>v or jsonb_array_length(p_state->'approvals')<>a+1 or p_state->'active' is distinct from previous->'active'
   or (entry->>'revision')::integer is distinct from v or entry->>'actor' is distinct from p_actor
   or entry->>'draftDigest' is distinct from previous->'versions'->(v-1)->>'digest'
   or entry->>'digest' is distinct from event->>'digest' or entry->'revision' is distinct from event->'revision'
   or entry->'template'->>'id' is distinct from p_template or entry->'template'->>'termId' is distinct from p_term
   or entry->'template'->'revision' is distinct from entry->'revision'
   or entry->'template'->'sourcePlan'->>'status' is distinct from 'approved'
   or entry->'template'->'sourcePlan'->>'approvedBy' is distinct from p_actor
   or ((entry->'template') - 'sourcePlan') is distinct from ((previous->'versions'->(v-1)->'draft'->'template') - 'sourcePlan')
   or ((entry->'template'->'sourcePlan') - array['status','approvedBy','authorityReference','reviewedStudentIds']) is distinct from ((previous->'versions'->(v-1)->'draft'->'template'->'sourcePlan') - array['status','approvedBy','authorityReference','reviewedStudentIds'])
   or exists(select 1 from jsonb_array_elements(previous->'approvals') x where x->'revision'=entry->'revision')
  then raise exception 'Invalid approved version'; end if;
 elsif event->>'action'='publish' then
  if v<1 or p_payload is not null then raise exception 'A reviewed version is required'; end if;
  if jsonb_array_length(p_state->'versions')<>v or jsonb_array_length(p_state->'approvals')<>a
   or (event->>'revision')::integer is distinct from v or p_state->'active'->'revision' is distinct from event->'revision'
   or p_state->'active'->>'digest' is distinct from event->>'digest' or p_state->'active' is not distinct from previous->'active'
   or not exists(select 1 from jsonb_array_elements(previous->'approvals') x where x->'revision'=event->'revision' and x->>'digest'=event->>'digest')
  then raise exception 'Invalid published version'; end if;
 else raise exception 'Unknown configuration transition'; end if;
 next_generation:=p_generation+1;
 insert into public.clearance_configuration_history(template_id,term_id,generation,state,actor) values(p_template,p_term,next_generation,p_state,p_actor);
 update public.clearance_configuration_heads set generation=next_generation where template_id=p_template and term_id=p_term;
 return next_generation;
end $$;
revoke all on function public.clearance_configuration_immutable() from public,anon,authenticated,service_role;
revoke all on function public.clearance_configuration_lock(text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.clearance_configuration_save(text,text,text,bigint,jsonb,text) from public,anon,authenticated,service_role;
commit;
