begin;

create or replace function public.admin_read_settings_roster(p_term_id text, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'count', summary.total,
    'updatedAt', summary.updated_at,
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object('studentId', selected.student_id, 'name', selected.display_name)
        order by selected.student_id
      )
      from (
        select memberships.student_id, identities.display_name
        from public.clearance_roster_memberships memberships
        join public.clearance_roster_identities identities using (student_id)
        where memberships.term_id = p_term_id
        order by memberships.student_id
        limit greatest(0, least(coalesce(p_limit, 0), 3000))
      ) selected
    ), '[]'::jsonb)
  )
  from (
    select count(*) as total, max(memberships.created_at) as updated_at
    from public.clearance_roster_memberships memberships
    where memberships.term_id = p_term_id
  ) summary;
$$;

revoke all on function public.admin_read_settings_roster(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_read_settings_roster(text, integer) to service_role;

commit;
