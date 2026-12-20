-- Rollout phase 2 (contract): apply only after phase 1 (public_project_details)
-- and the server-masked application release are deployed, verified, and serving
-- all traffic. Rollback after this migration is fail-closed: prior-release anon
-- financial queries fail with 42501 unless an owner-approved recovery path runs.
-- The public board masks peso amounts on the server. Keep exact inputs and
-- expense-derived project totals off the anonymous Data API in every mode.
begin;

-- A table-level grant overrides any column restriction. Keep nonfinancial
-- metadata readable under the original publication RLS policies.
revoke select on table public.expenses, public.projects, public.academic_terms, public.term_funds
  from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator;
revoke select (amount_cents) on public.expenses
  from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator;
revoke select (details) on public.projects
  from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator;
revoke select (opening_cents) on public.academic_terms
  from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator;
revoke select (inflow_cents, committed_cents, spent_override_cents) on public.term_funds
  from public, anon, authenticated, fte_clearance_runtime, fte_clearance_operator;

grant select (receipt, council_id, term_id, description, category, transacted_on,
  posted_on, status, file_path, created_at, updated_at, void_reason, voided_at)
  on public.expenses to anon, authenticated;
grant select (id, council_id, term_id, slug, name, status, published, summary,
  created_at, updated_at, details_public, card_meta_public)
  on public.projects to anon, authenticated;
grant select (id, council_id, slug, academic_year, name, starts_on, ends_on,
  publication_status, created_at, is_current, label, updated_at)
  on public.academic_terms to anon, authenticated;
grant select (term_id, updated_at, spent_note) on public.term_funds to anon, authenticated;

-- Project financial projections return exact peso inputs for server masking only.
-- Fails closed atomically if phase 1 has not created public_project_details yet.
revoke all on function public.public_project_details(text)
  from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;
grant execute on function public.public_project_details(text) to service_role;

notify pgrst, 'reload schema';
commit;
