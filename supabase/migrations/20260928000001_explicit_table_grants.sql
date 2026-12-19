-- Existing Supabase projects may grant DML to API roles by default. RLS currently
-- blocks those writes, but the table privileges should express the same boundary.
-- Reapplying this migration is safe and leaves the existing read policies intact.

revoke all on table
  public.councils,
  public.academic_terms,
  public.projects,
  public.events,
  public.officers,
  public.meetings,
  public.expenses,
  public.finance_documents,
  public.official_records,
  public.reports,
  public.messages,
  public.site_settings
from public, anon, authenticated, service_role;

grant select on table
  public.councils,
  public.academic_terms,
  public.projects,
  public.events,
  public.officers,
  public.meetings,
  public.expenses,
  public.finance_documents,
  public.official_records,
  public.reports,
  public.site_settings
to anon, authenticated;

-- Messages are a private admin inbox. Service-role access is server-side only.
grant select, insert, update, delete on table
  public.councils,
  public.academic_terms,
  public.projects,
  public.events,
  public.officers,
  public.meetings,
  public.expenses,
  public.finance_documents,
  public.official_records,
  public.reports,
  public.messages,
  public.site_settings
to service_role;
