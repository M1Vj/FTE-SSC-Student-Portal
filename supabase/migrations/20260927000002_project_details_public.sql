-- Admin detail visibility: admins can hide a project's public detail page.
-- Nullable by design: existing rows resolve through the status default
-- (details_public ?? (status = 'Completed')) in
-- parseSupabaseProjectDetailsPublic, so no backfill rewrites history.
-- RLS is unchanged: the table-wide SELECT grant in 20260926000002_rls.sql
-- already exposes new columns to anon/authenticated, and no view enumerates
-- project columns.
alter table public.projects
  add column if not exists details_public boolean;

comment on column public.projects.details_public is
  'When false, the project still shows as a greyed card publicly but /projects/<slug> renders a "Details not yet public" state. Null means the status default: public for Completed, hidden for Ongoing and Proposed.';
