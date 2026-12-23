-- Payment and attendance lists copy program and year with each student. The
-- running app reads only studentId and name, so it ignores the extra keys.
begin;
-- Fail quickly instead of queueing live requests behind this change.
set local lock_timeout='5s';
create or replace function public.admin_read_settings_roster(p_term_id text,p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
 with directory as (
   select membership.student_id,coalesce(details.profile->>'name',identity.display_name) as display_name,
     coalesce(details.profile->>'program','') as program,coalesce(details.profile->>'year','') as year,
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
   'rows',coalesce((select jsonb_agg(jsonb_build_object(
       'studentId',student_id,'name',display_name,'program',program,'year',year) order by student_id)
     from (select student_id,display_name,program,year from directory where not archived order by student_id
           limit greatest(0,least(coalesce(p_limit,0),3000))) selected),'[]'::jsonb)
 ) from directory;
$$;
revoke all on function public.admin_read_settings_roster(text, integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_read_settings_roster(text, integer) to service_role;
commit;
