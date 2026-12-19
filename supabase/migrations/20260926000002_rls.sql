-- 20260926000002_rls.sql
-- Row Level Security: public read of PUBLISHED and ARCHIVED content; writes service-role only.
--
-- Model:
--   - RLS is ENABLED on every table below.
--   - Public (anon + authenticated) gets SELECT only, and only rows whose term
--     (or council, for site_settings/councils) is published OR archived:
--       academic_terms.publication_status in ('published', 'archived')
--     Archived terms are public history: the board's term switcher serves them
--     with a historical banner (see resolvePublicBoard), so hiding them would
--     break the archive. There is no 'draft' status today; if one is added,
--     tighten these predicates to exclude it.
--   - Term-scoped tables join their term_id to academic_terms for this check.
--   - There are intentionally NO INSERT/UPDATE/DELETE policies for anon/authenticated,
--     so app writes must use the service-role key server-side (bypasses RLS).
--     The service_role role bypasses RLS by design; anon/authenticated do not.
--   - messages has NO public SELECT at all (private inbox, service-role only).
--   - Keep local admin on scrypt (src/lib/auth/local-auth.ts); Supabase Auth NOT in use.

-- Enable RLS on all foundation tables.
alter table public.councils enable row level security;
alter table public.academic_terms enable row level security;
alter table public.projects enable row level security;
alter table public.events enable row level security;
alter table public.officers enable row level security;
alter table public.meetings enable row level security;
alter table public.expenses enable row level security;
alter table public.finance_documents enable row level security;
alter table public.official_records enable row level security;
alter table public.reports enable row level security;
alter table public.messages enable row level security;
alter table public.site_settings enable row level security;

-- Least-privilege grants: public roles read-only. Writes stay with service_role
-- (and postgres owner). No write grants to anon/authenticated.
grant select on public.councils to anon, authenticated;
grant select on public.academic_terms to anon, authenticated;
grant select on public.projects to anon, authenticated;
grant select on public.events to anon, authenticated;
grant select on public.officers to anon, authenticated;
grant select on public.meetings to anon, authenticated;
grant select on public.expenses to anon, authenticated;
grant select on public.finance_documents to anon, authenticated;
grant select on public.official_records to anon, authenticated;
grant select on public.reports to anon, authenticated;
grant select on public.site_settings to anon, authenticated;
-- messages: no grant to anon/authenticated (service-role only).

-- Councils: public identity row. Single council today ('fte-ssc').
-- Read is open; a council with zero published terms simply yields empty board data.
drop policy if exists "public_read_councils" on public.councils;
create policy "public_read_councils" on public.councils
  for select to anon, authenticated
  using (true);

-- Academic terms: published AND archived terms are publicly readable.
-- Archived terms (e.g. TERM-2025-2026-SECOND, TERM-2025-2026-MIDYEAR) are
-- public history: the board's term switcher serves them with a historical
-- banner (see resolvePublicBoard), so hiding them would break the archive.
-- Service_role can still read/write everything; no public term is hidden.
drop policy if exists "public_read_published_terms" on public.academic_terms;
create policy "public_read_published_terms" on public.academic_terms
  for select to anon, authenticated
  using (publication_status in ('published', 'archived'));

-- Projects: public only when the parent term is published AND the row is published.
drop policy if exists "public_read_published_projects" on public.projects;
create policy "public_read_published_projects" on public.projects
  for select to anon, authenticated
  using (
    published = true
    and exists (
      select 1 from public.academic_terms t
      where t.id = projects.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Events: public only when the parent term is published.
drop policy if exists "public_read_published_events" on public.events;
create policy "public_read_published_events" on public.events
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.academic_terms t
      where t.id = events.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Officers: public only when the parent term is published.
drop policy if exists "public_read_published_officers" on public.officers;
create policy "public_read_published_officers" on public.officers
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.academic_terms t
      where t.id = officers.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Meetings: public only when the parent term is published.
drop policy if exists "public_read_published_meetings" on public.meetings;
create policy "public_read_published_meetings" on public.meetings
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.academic_terms t
      where t.id = meetings.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Expenses: public only when the parent term is published AND status is Published.
-- Fixture import mapping: src/domain/fixture.ts EXPENSES use status 'Approved',
-- which MUST be normalized to 'Published' on import/seed — 'Approved' rows are
-- never publicly readable under this policy (only service_role sees them).
drop policy if exists "public_read_published_expenses" on public.expenses;
create policy "public_read_published_expenses" on public.expenses
  for select to anon, authenticated
  using (
    status = 'Published'
    and exists (
      select 1 from public.academic_terms t
      where t.id = expenses.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Finance documents: public only when parent term published AND doc Published.
drop policy if exists "public_read_published_finance_documents" on public.finance_documents;
create policy "public_read_published_finance_documents" on public.finance_documents
  for select to anon, authenticated
  using (
    status = 'Published'
    and exists (
      select 1 from public.academic_terms t
      where t.id = finance_documents.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Official records: public only when parent term published AND doc Published.
drop policy if exists "public_read_published_official_records" on public.official_records;
create policy "public_read_published_official_records" on public.official_records
  for select to anon, authenticated
  using (
    status = 'Published'
    and exists (
      select 1 from public.academic_terms t
      where t.id = official_records.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Reports: public only when parent term published AND doc Published.
drop policy if exists "public_read_published_reports" on public.reports;
create policy "public_read_published_reports" on public.reports
  for select to anon, authenticated
  using (
    status = 'Published'
    and exists (
      select 1 from public.academic_terms t
      where t.id = reports.term_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Site settings: public only when the council has at least one published term.
drop policy if exists "public_read_published_site_settings" on public.site_settings;
create policy "public_read_published_site_settings" on public.site_settings
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.academic_terms t
      where t.council_id = site_settings.council_id
        and t.publication_status in ('published', 'archived')
    )
  );

-- Messages: intentionally NO public policy. Only service_role (RLS bypass) may
-- SELECT/INSERT/UPDATE/DELETE. Do not add an anon/authenticated policy here.
