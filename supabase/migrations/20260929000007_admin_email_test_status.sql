-- DAL3c #17 tracks email delivery test status on admin_settings
-- (not_configured, configured_untested, test_succeeded, test_failed with an
-- ISO timestamp and a short detail). Service role only, like the other
-- admin_settings columns. Reapplying is safe.

alter table public.admin_settings
  add column if not exists email_test_state text not null default 'not_configured'
    check (email_test_state in ('not_configured', 'configured_untested', 'test_succeeded', 'test_failed'));

alter table public.admin_settings
  add column if not exists email_test_at timestamptz null;

alter table public.admin_settings
  add column if not exists email_test_detail text null;
