-- supabase/seed.sql
-- Minimal local seed mirroring fixtures:
--   COUNCIL_ID = 'fte-ssc' (src/domain/public-board-fixture.ts:34)
--   3 terms: TERM-2026-2027-FIRST (published), TERM-2025-2026-SECOND (archived),
--            TERM-2025-2026-MIDYEAR (archived)
--   1 sample site_settings row driving homepage section order.
-- Run via `supabase db reset` (applies migrations + this seed) — see docs/SUPABASE.md.
-- Idempotent: safe to re-run with ON CONFLICT DO UPDATE.

insert into public.councils (id, name, university, motto)
values (
  'fte-ssc',
  'Faculty of Teacher Education Supreme Student Council',
  'Visayas State University — Baybay Campus',
  'Transparency Creates Trust. Accountability Builds Leadership.'
)
on conflict (id) do update set
  name = excluded.name,
  university = excluded.university,
  motto = excluded.motto;

insert into public.academic_terms
  (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status)
values
  ('TERM-2026-2027-FIRST', 'fte-ssc', 'ay-2026-2027-first-semester',
   '2026-2027', 'First Semester', '2026-08-01', '2026-12-19', 'published'),
  ('TERM-2025-2026-SECOND', 'fte-ssc', 'ay-2025-2026-second-semester',
   '2025-2026', 'Second Semester', '2026-01-05', '2026-05-29', 'archived'),
  ('TERM-2025-2026-MIDYEAR', 'fte-ssc', 'ay-2025-2026-midyear',
   '2025-2026', 'Midyear', '2026-06-08', '2026-07-18', 'archived')
on conflict (id) do update set
  council_id = excluded.council_id,
  slug = excluded.slug,
  academic_year = excluded.academic_year,
  name = excluded.name,
  starts_on = excluded.starts_on,
  ends_on = excluded.ends_on,
  publication_status = excluded.publication_status;

insert into public.site_settings
  (council_id, hero_eyebrow, hero_title_line1, hero_title_line2, announcement, sections,
   academic_year, current_term, board_title, tagline, footer_quote,
   hero_headline, hero_copy, primary_cta, secondary_cta,
   featured_initiative, featured_event,
   announcement_title, announcement_body, show_announcements, show_events, announcement_count,
   projects_title, projects_subtitle, funds_title, funds_subtitle,
   documents_title, documents_subtitle, officers_title, officers_subtitle,
   events_title, events_subtitle, footer_organization, footer_address)
values (
  'fte-ssc',
  'Open governance · informed students',
  'Open governance.',
  'Informed students.',
  null,
  '["projects","funds","documents","officers"]'::jsonb,
  'AY 2026–2027',
  'First Semester',
  'FTE SSC Student Portal',
  'Student Portal',
  'Transparency Creates Trust. Accountability Builds Leadership.',
  'Open governance. Informed students.',
  'Follow your council’s projects, spending, documents, and events.',
  'Browse Projects',
  'See the Spending',
  'teaching-laboratory-revitalization',
  'FTE Learning Caravan 2026',
  'Council announcements',
  'Verified updates from the FTE-SSC council.',
  true,
  true,
  4,
  'Projects',
  'Browse project status, timelines, spending, and supporting documents.',
  'Public Finance',
  'Where the council''s funds came from and where every peso went this term.',
  'Documents',
  'Supporting records stay linked to the finance view.',
  'Officers',
  'The student leaders accountable for this term, with their meeting attendance.',
  'Events',
  '',
  'Faculty of Teacher Education Supreme Student Council',
  'Visayas State University · Baybay City, Leyte'
)
on conflict (council_id) do update set
  hero_eyebrow = excluded.hero_eyebrow,
  hero_title_line1 = excluded.hero_title_line1,
  hero_title_line2 = excluded.hero_title_line2,
  announcement = excluded.announcement,
  sections = excluded.sections,
  academic_year = excluded.academic_year,
  current_term = excluded.current_term,
  board_title = excluded.board_title,
  tagline = excluded.tagline,
  footer_quote = excluded.footer_quote,
  hero_headline = excluded.hero_headline,
  hero_copy = excluded.hero_copy,
  primary_cta = excluded.primary_cta,
  secondary_cta = excluded.secondary_cta,
  featured_initiative = excluded.featured_initiative,
  featured_event = excluded.featured_event,
  announcement_title = excluded.announcement_title,
  announcement_body = excluded.announcement_body,
  show_announcements = excluded.show_announcements,
  show_events = excluded.show_events,
  announcement_count = excluded.announcement_count,
  projects_title = excluded.projects_title,
  projects_subtitle = excluded.projects_subtitle,
  funds_title = excluded.funds_title,
  funds_subtitle = excluded.funds_subtitle,
  documents_title = excluded.documents_title,
  documents_subtitle = excluded.documents_subtitle,
  officers_title = excluded.officers_title,
  officers_subtitle = excluded.officers_subtitle,
  events_title = excluded.events_title,
  events_subtitle = excluded.events_subtitle,
  footer_organization = excluded.footer_organization,
  footer_address = excluded.footer_address,
  updated_at = now();
