-- 20260926000003_site_settings_canonical.sql
-- Canonical site_settings columns, 1:1 with the contract in
-- src/domain/site-settings.ts (SNAKE_CASE_ALIASES + show_announcements,
-- announcement_count; sections jsonb + council_id pk already exist).
--
-- Non-destructive: ADD COLUMN IF NOT EXISTS only; legacy columns
-- (hero_eyebrow, hero_title_line1, hero_title_line2, announcement) are left
-- untouched. No data backfill here — the code-side parser
-- (parseSiteSettings) falls back to DEFAULT_SITE_SETTINGS per field, so
-- existing rows read sanely until the admin form saves canonical values.
-- Column defaults mirror DEFAULT_SITE_SETTINGS for the same reason.

alter table public.site_settings
  add column if not exists academic_year text not null default 'AY 2026–2027',
  add column if not exists current_term text not null default 'First Semester',
  add column if not exists board_title text not null default 'FTE-SSC Transparency Board',
  add column if not exists tagline text not null default 'Transparency Creates Trust.',
  add column if not exists footer_quote text not null default 'Transparency Creates Trust. Accountability Builds Leadership.',
  add column if not exists hero_headline text not null default 'Better Students. A Brighter Tomorrow.',
  add column if not exists hero_copy text not null default 'Transparent projects. Accountable spending. A stronger FTE community through verified student governance.',
  add column if not exists primary_cta text not null default 'View Projects',
  add column if not exists secondary_cta text not null default 'Explore Spending',
  add column if not exists featured_initiative text not null default 'teaching-laboratory-revitalization',
  add column if not exists featured_event text not null default 'FTE Learning Caravan 2026',
  add column if not exists announcement_title text not null default 'Council announcements',
  add column if not exists announcement_body text not null default 'Verified updates from the FTE-SSC council.',
  add column if not exists show_announcements boolean not null default true,
  add column if not exists announcement_count integer not null default 3;
