-- Public footer stamps: latest admin change to public content and latest officer sign-in.
-- Returns only two timestamps; anon reaches the private tables solely through this definer function.
begin;
create function public.public_site_activity()
returns table (last_edit_at timestamptz, last_access_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select
    (
      select max(a.occurred_at)
      from public.admin_audit_log a
      where a.entity_type in (
        'projects', 'expenses', 'finance_documents', 'official_records',
        'reports', 'officers', 'meetings', 'meeting', 'meeting_attendance',
        'site_settings', 'academic_terms', 'event'
      )
    ) as last_edit_at,
    (
      select max(o.last_sign_in_at)
      from public.admin_accounts o
      where o.council_id = 'fte-ssc'
    ) as last_access_at;
$$;
revoke all on function public.public_site_activity() from public, anon, authenticated, service_role;
grant execute on function public.public_site_activity() to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
