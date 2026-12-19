-- supabase/seed-demo.sql
--
-- Demo dataset for the stakeholder walkthrough. Every value is copied from the
-- fixtures the sandbox already shows, so the hosted board reads the same as the
-- local sandbox, and no real people: every name and address is a fixture
-- fiction on the reserved .example domain. Two disclosed exceptions to "copied
-- straight from the fixtures", both marked where they appear: the meeting
-- titles/labels the admin fixture carries but the public publication does not,
-- and the eight extra event_images gallery rows added by lane PUBD, which reuse
-- existing public/images assets and say in their own comment that they are
-- demonstration images rather than event provenance.
--
-- Sources (fixture file:line anchors are in the section comments below)
--   src/domain/public-board-fixture.ts  resolved per-term public board (CURRENT,
--                                         HISTORICAL, MIDYEAR publications)
--   src/domain/fixture.ts               ORG, FUNDS, ADMIN_RECORDS, MESSAGES
--   src/domain/events-fixture.ts        CURRENT_EVENTS, HISTORICAL_EVENTS
--   src/server/admin/sandbox-store.ts   admin-side demo rows (draft/archive
--                                         states and the meeting convention)
--
-- How to run: psql against the target database, as a role that may write
-- (postgres locally, service role in production). This file is NOT referenced
-- by supabase/config.toml, so `supabase db reset` does not apply it.
--
-- Idempotency: inserts preserve existing rows. Term convergence and exact
-- legacy-placeholder repairs are guarded so repeat applies change no values,
-- timestamps or audit rows. Custom site copy and nonempty portraits survive.
--
-- Site copy: repairs only exact known placeholders from the former minimal seed.
-- Custom council copy is preserved; board demo content remains fixture-derived.
--
-- Do not add real personal data. The fixture people are fictional and use the
-- reserved .example domain, which can never resolve.

begin;

-- Attribute the audit rows this seed writes. capture_admin_audit reads
-- x-admin-actor out of request.headers (20260928000004) and falls back to
-- session_user, which would credit every demo row to "postgres". Naming the
-- file keeps the demo audit trail readable and still honest: it says exactly
-- what wrote the rows.
set local request.headers = '{"x-admin-actor":"supabase/seed-demo.sql",
  "x-request-id":"supabase/seed-demo.sql"}';

-- Preconditions. Both fail loudly, because this file converges real state: the
-- current-term pointer, the opening balance and the footer statement. Silently
-- moving those on somebody else's data would be worse than refusing to run.
do $$
declare
  foreign_projects integer;
  foreign_terms integer;
begin
  -- 1. the site_settings row that supabase/seed.sql creates
  if not exists (select 1 from public.site_settings where council_id = 'fte-ssc') then
    raise exception
      'seed-demo.sql expects the site_settings row from supabase/seed.sql: apply'
      ' supabase/seed.sql first, then this file.';
  end if;

  -- 2. no board content the demo does not own. Re-running the seed over its
  --    own rows is fine and is the whole point; seeding over a real project is
  --    not, so refuse rather than add demo rows beside real ones.
  select count(*) into foreign_projects
  from public.projects p
  where p.id <> all (array(select unnest('{PROJ-2026-001,PROJ-2026-002,PROJ-2026-003,PROJ-2026-004,PROJ-2026-005,PROJ-2026-006,PROJ-2026-007,PROJ-2026-008,PROJ-2025-SECOND-001,PROJ-2025-SECOND-002,PROJ-2025-SECOND-003,PROJ-2025-MIDYEAR-001,PROJ-2025-MIDYEAR-002,PROJ-2025-MIDYEAR-003,PROJ-2025-MIDYEAR-004,PROJ-2025-MIDYEAR-005}'::text[])));

  select count(*) into foreign_terms
  from public.academic_terms t
  where t.id <> all (array(select unnest('{TERM-2026-2027-FIRST,TERM-2025-2026-SECOND,TERM-2025-2026-MIDYEAR}'::text[])));

  if foreign_projects > 0 or foreign_terms > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % project row(s) and'
      ' % term row(s) are not part of the demo dataset. Point it at an empty'
      ' project, or load supabase/seed-demo.sql on a fresh database.',
      foreign_projects, foreign_terms;
  end if;
end
$$;

-- ---------------------------------------------------------------- councils
-- src/domain/fixture.ts ORG (src/domain/public-board-fixture.ts:36 COUNCIL_ID).
insert into public.councils (id, name, university, motto)
values ('fte-ssc', 'Faculty of Teacher Education Supreme Student Council', 'Visayas State University — Baybay Campus', 'Transparency Creates Trust. Accountability Builds Leadership.')
on conflict (id) do nothing;


-- ---------------------------------------------------------------- academic terms
-- Three terms with the fixture slugs and windows (public-board-fixture.ts:37-42
-- and src/domain/fixture.ts terms). opening_cents comes from each term's
-- resolved funds snapshot, the same source the admin store reads.
insert into public.academic_terms
  (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents, label)
values
  ('TERM-2026-2027-FIRST', 'fte-ssc', 'ay-2026-2027-first-semester', '2026-2027', 'First Semester', '2026-08-01'::date, '2026-12-19'::date, 'published', 12000000, 'AY 2026-2027 - First Semester'),
  ('TERM-2025-2026-SECOND', 'fte-ssc', 'ay-2025-2026-second-semester', '2025-2026', 'Second Semester', '2026-01-05'::date, '2026-05-29'::date, 'published', 8000000, 'AY 2025-2026 - Second Semester'),
  ('TERM-2025-2026-MIDYEAR', 'fte-ssc', 'ay-2025-2026-midyear', '2025-2026', 'Midyear', '2026-06-08'::date, '2026-07-18'::date, 'archived', 10000000, 'AY 2025-2026 - Midyear')
-- Conflict target is the primary key, deliberately, not a bare ON CONFLICT:
-- these tables also carry unique (term_id, slug). A bare target would swallow
-- a slug collision as silently as a re-apply, so a genuine divergence fails
-- loudly instead of leaving the demo half-seeded.
on conflict (id) do nothing;

-- supabase/seed.sql already inserted these three rows, so the INSERT above
-- matched nothing and every column it names kept whatever seed.sql wrote. The
-- demo therefore needs the values the fixtures state, converged by hand. Each
-- UPDATE is guarded on the value it would write, so a second run matches zero
-- rows and the academic_terms audit trigger never fires twice.
update public.academic_terms
set publication_status = 'published', label = 'AY 2026-2027 - First Semester'
where id = 'TERM-2026-2027-FIRST'
  and (publication_status is distinct from 'published' or label is distinct from 'AY 2026-2027 - First Semester');

update public.academic_terms
set publication_status = 'published', label = 'AY 2025-2026 - Second Semester'
where id = 'TERM-2025-2026-SECOND'
  and (publication_status is distinct from 'published' or label is distinct from 'AY 2025-2026 - Second Semester');

update public.academic_terms
set publication_status = 'archived', label = 'AY 2025-2026 - Midyear'
where id = 'TERM-2025-2026-MIDYEAR'
  and (publication_status is distinct from 'archived' or label is distinct from 'AY 2025-2026 - Midyear');

-- Then the pointer. A partial unique index allows only one is_current term
-- per council (academic_terms_one_current_per_council), so it is moved in
-- two steps. The clear step is guarded on the pointer sitting on SOME OTHER
-- term, not merely on being true: an unguarded clear would fire on every
-- run and rewrite the pointer twice per run. Both steps share this
-- transaction, so a failure cannot leave the board with no current term.
update public.academic_terms
set is_current = false
where council_id = 'fte-ssc'
  and is_current
  and id <> 'TERM-2026-2027-FIRST';

update public.academic_terms
set is_current = true
where id = 'TERM-2026-2027-FIRST'
  and not is_current;



-- Funds opening balance for the current term, from fixture.FUNDS.
update public.academic_terms
set opening_cents = 12000000
where id = 'TERM-2026-2027-FIRST'
  and opening_cents is distinct from 12000000;


-- Known old seed placeholders only. Admin-authored values are never replaced.
-- Values mirror DEFAULT_SITE_SETTINGS in src/domain/site-settings.ts.
update public.site_settings set current_term = 'First Semester' where council_id = 'fte-ssc' and current_term = 'First Semester · Local Seed';
update public.site_settings set board_title = 'FTE SSC Student Portal' where council_id = 'fte-ssc' and board_title = 'FTE-SSC Transparency Board — Local Seed';
update public.site_settings set tagline = 'Student Portal' where council_id = 'fte-ssc' and tagline = 'Open books. Verified spending.';
update public.site_settings set footer_quote = 'Transparency Creates Trust. Accountability Builds Leadership.' where council_id = 'fte-ssc' and footer_quote = 'Seed footer: transparency creates trust.';
update public.site_settings set announcement_title = 'Council announcements' where council_id = 'fte-ssc' and announcement_title = 'Seed announcement';
update public.site_settings set announcement_body = 'Verified updates from the FTE-SSC council.' where council_id = 'fte-ssc' and announcement_body = 'Seeded while the local stack is up.';

-- Fixture reconciliation ledger, preserved on repeat applies.
insert into public.term_funds(term_id, inflow_cents, committed_cents) values
 ('TERM-2026-2027-FIRST',1500000,1550000),
 ('TERM-2025-2026-SECOND',2000000,300000),
 ('TERM-2025-2026-MIDYEAR',1200000,1050000)
on conflict (term_id) do nothing;

-- Match the older and Midyear funds snapshots as well as the current one.
update public.academic_terms set opening_cents = 8000000
where id in ('TERM-2025-2026-SECOND','TERM-2025-2026-MIDYEAR') and opening_cents is distinct from 8000000;

-- ---------------------------------------------------------------- officers
-- people + appointments per term (public-board-fixture.ts publications: people
-- are fictional, .example addresses). position/committee come from the term's
-- appointment, and sort_order follows the appointment order. active is set
-- true: the admin sandbox seeds every fixture officer active
-- (src/server/admin/sandbox-store.ts:260-263) and the anon RLS policies
-- filter officers by their TERM's publication status, not by active, so
-- this flag never changes what the public board can read.
insert into public.officers
  (term_id, id, council_id, name, position, committee, email, office_hours, sort_order, active)
values
  ('TERM-2026-2027-FIRST', 'A', 'fte-ssc', 'Mara Calder', 'President', 'Executive Committee', 'mara.calder@fte-ssc.example', 'Mon 1–3 PM', 1, true),
  ('TERM-2026-2027-FIRST', 'B', 'fte-ssc', 'Nico Solis', 'Vice President', 'Internal Affairs', 'nico.solis@fte-ssc.example', 'Tue 10 AM–12 PM', 2, true),
  ('TERM-2026-2027-FIRST', 'C', 'fte-ssc', 'Rhea Quill', 'Secretary', 'Documentation Committee', 'rhea.quill@fte-ssc.example', 'Wed 2–4 PM', 3, true),
  ('TERM-2026-2027-FIRST', 'D', 'fte-ssc', 'Tomas Vale', 'Treasurer', 'Finance Committee', 'tomas.vale@fte-ssc.example', 'Thu 9–11 AM', 4, true),
  ('TERM-2025-2026-SECOND', 'H-A', 'fte-ssc', 'Liora Vale', 'Chairperson', 'Executive Committee', 'liora.vale.second@fte-ssc.example', 'Mon 9–11 AM', 1, true),
  ('TERM-2025-2026-SECOND', 'H-B', 'fte-ssc', 'Paolo Rivas', 'Vice Chairperson', 'Internal Affairs', 'paolo.rivas.second@fte-ssc.example', 'Tue 1–3 PM', 2, true),
  ('TERM-2025-2026-SECOND', 'H-C', 'fte-ssc', 'Nia Marlow', 'Secretary', 'Documentation Committee', 'nia.marlow.second@fte-ssc.example', 'Wed 10 AM–12 PM', 3, true),
  ('TERM-2025-2026-SECOND', 'H-D', 'fte-ssc', 'Oren Dalis', 'Treasurer', 'Finance Committee', 'oren.dalis.second@fte-ssc.example', 'Thu 2–4 PM', 4, true),
  ('TERM-2025-2026-MIDYEAR', 'MY-A', 'fte-ssc', 'Tala Serrano', 'Chairperson', 'Executive Committee', 'tala.serrano.midyear@fte-ssc.example', 'Mon 10 AM–12 PM', 1, true),
  ('TERM-2025-2026-MIDYEAR', 'MY-B', 'fte-ssc', 'Ivo Mercado', 'Vice Chairperson', 'Internal Affairs', 'ivo.mercado.midyear@fte-ssc.example', 'Tue 1–3 PM', 2, true),
  ('TERM-2025-2026-MIDYEAR', 'MY-C', 'fte-ssc', 'Sela Navarro', 'Secretary', 'Documentation Committee', 'sela.navarro.midyear@fte-ssc.example', 'Wed 9–11 AM', 3, true),
  ('TERM-2025-2026-MIDYEAR', 'MY-D', 'fte-ssc', 'Bram Dizon', 'Treasurer', 'Finance Committee', 'bram.dizon.midyear@fte-ssc.example', 'Thu 2–4 PM', 4, true),
  ('TERM-2025-2026-MIDYEAR', 'MY-E', 'fte-ssc', 'Kira Santos', 'Member-at-Large', 'Community Engagement Committee', 'kira.santos.midyear@fte-ssc.example', 'Fri 10 AM–12 PM', 5, true)
on conflict (term_id, id) do nothing;

-- The same fixture portrait bytes are also served under the constrained /images/ path.
-- Only empty portraits are filled; preserve any admin-supplied image.
update public.officers o set portrait_path = p.path
from (values ('A','/images/officers/officer-1.webp'), ('B','/images/officers/officer-2.webp'),
 ('C','/images/officers/officer-3.webp'), ('D','/images/officers/officer-4.webp')) p(id,path)
where o.term_id = 'TERM-2026-2027-FIRST' and o.id = p.id and o.portrait_path is null;

-- ---------------------------------------------------------------- projects
-- Per-term project publications with their details jsonb, SDG list and budgets.
-- details_public / card_meta_public are null here, which resolves through the
-- same public branch the fixture uses (src/domain/public-board.ts
-- resolveProjectDetailsPublic / resolveProjectCardMetaPublic).
insert into public.projects
  (id, term_id, council_id, slug, name, status, summary, details, published)
values
  ('PROJ-2026-001', 'TERM-2026-2027-FIRST', 'fte-ssc', 'project-basa', 'Project Basa — Reading Corners for Future Teachers', 'Completed', 'Three reading corners now support peer-led learning activities.', '{"description":"A learning-materials initiative that established three reading corners for future teachers.","objectives":["Establish 3 reading corners for future teachers","Organize donated and purchased learning materials","Support peer-led reading activities"],"owner":"Learning Access Committee","budgetPlannedCents":1832050,"budgetSpentCents":1832050,"linkedReceipt":"OR-2026-040","timeline":"11 Aug 2026–04 Sep 2026","sdgs":"SDG 4 · Quality Education","currentStatus":"Completed · 100% · Reported 04 Sep 2026","accomplishment":[{"value":"3","label":"reading corners completed"},{"value":"420","label":"learning materials catalogued"},{"value":"96","label":"student participants"}],"photos":["Reading corner setup","Learning materials cataloguing","Peer reading session","Volunteer orientation","Accessibility review","Completion walkthrough"],"documents":[{"id":"PR-CUR-001","label":"Completion report PR-CUR-001","filePath":"/documents/PR-CUR-001.pdf"},{"id":"RS-CUR-001","label":"Resolution RS-CUR-001","filePath":"/documents/RS-CUR-001.pdf"},{"id":"OR-2026-040","label":"Receipt OR-2026-040","filePath":"/documents/OR-2026-040.pdf"}]}'::jsonb, true),
  ('PROJ-2026-002', 'TERM-2026-2027-FIRST', 'fte-ssc', 'teaching-laboratory-revitalization', 'Teaching Laboratory Revitalization', 'Ongoing', 'A staged refresh of teaching-lab workstations and safety materials.', '{"description":"A phased improvement of shared teaching-lab workstations, storage, and safety materials.","objectives":["Refresh 12 shared workstations","Add accessible storage and safety signage","Document each completed lab phase"],"owner":"Learning Facilities Committee","budgetPlannedCents":1900000,"budgetSpentCents":1245000,"linkedReceipt":"OR-2026-041","timeline":"12 Aug 2026–30 Oct 2026","sdgs":"SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure","currentStatus":"Ongoing · 66% · Update 30 Oct 2026","accomplishment":[{"value":"8","label":"workstations refreshed"},{"value":"2","label":"safety walkthroughs completed"}],"photos":["Workstation refresh","Safety signage review"],"documents":[{"id":"PR-CUR-002","label":"Progress report PR-CUR-002","filePath":"/documents/PR-CUR-002.pdf"},{"id":"RS-CUR-002","label":"Resolution RS-CUR-002","filePath":"/documents/RS-CUR-002.pdf"},{"id":"OR-2026-041","label":"Receipt OR-2026-041","filePath":"/documents/OR-2026-041.pdf"}]}'::jsonb, true),
  ('PROJ-2026-003', 'TERM-2026-2027-FIRST', 'fte-ssc', 'peer-mentoring-hub', 'Peer Mentoring Hub', 'Proposed', 'A proposed peer-mentoring program for first-year education majors.', '{"description":"A proposed peer-mentoring program; the linked receipt records planning-workshop costs before the full request is reviewed.","objectives":["Recruit 24 peer mentors","Offer three guided study cohorts","Measure participation and referral needs"],"owner":"Student Development Committee","budgetPlannedCents":1600000,"budgetSpentCents":750000,"linkedReceipt":"OR-2026-039","timeline":"15 Oct 2026–12 Dec 2026","sdgs":"SDG 4 · Quality Education · SDG 10 · Reduced Inequalities","currentStatus":"Proposed · planning spend recorded · Review scheduled 12 Sep 2026","accomplishment":[{"value":"3","label":"mentor cohorts planned"}],"photos":["Mentor orientation plan"],"documents":[{"id":"PR-CUR-003","label":"Proposal brief PR-CUR-003","filePath":"/documents/PR-CUR-003.pdf"},{"id":"RS-CUR-003","label":"Resolution RS-CUR-003","filePath":"/documents/RS-CUR-003.pdf"},{"id":"OR-2026-039","label":"Receipt OR-2026-039","filePath":"/documents/OR-2026-039.pdf"}]}'::jsonb, true),
  ('PROJ-2026-004', 'TERM-2026-2027-FIRST', 'fte-ssc', 'learning-access-toolkit', 'Learning Access Toolkit', 'Completed', 'Portable lesson kits now support supervised practice in partner classrooms.', '{"description":"A learning-materials program that assembled portable lesson kits for supervised teaching practice.","objectives":["Assemble 18 portable lesson kits","Label reusable materials for shared checkout","Document handoff and inventory checks"],"owner":"Learning Access Committee","budgetPlannedCents":640000,"budgetSpentCents":640000,"linkedReceipt":"OR-2026-033","timeline":"20 Oct 2026–28 Nov 2026","sdgs":"SDG 4 · Quality Education","currentStatus":"Completed · 100% · Reported 28 Nov 2026","accomplishment":[{"value":"18","label":"lesson kits assembled"},{"value":"12","label":"practice classrooms supported"},{"value":"54","label":"checkout records logged"}],"photos":["Toolkit assembly","Classroom kit handoff","Inventory review"],"documents":[{"id":"LIQ-2026-033","label":"Learning Access Toolkit liquidation LIQ-2026-033","filePath":"/documents/LIQ-2026-033.pdf"},{"id":"OR-2026-033","label":"Receipt OR-2026-033","filePath":"/documents/OR-2026-033.pdf"}]}'::jsonb, true),
  ('PROJ-2026-005', 'TERM-2026-2027-FIRST', 'fte-ssc', 'digital-portfolio-lab', 'Digital Portfolio Lab', 'Ongoing', 'A staged lab build gives future teachers an accessible home for teaching portfolios.', '{"description":"A phased lab upgrade that equips students to build and review accessible digital teaching portfolios.","objectives":["Configure 10 portfolio workstations","Publish an accessible portfolio starter kit","Run two guided portfolio clinics"],"owner":"Learning Facilities Committee","budgetPlannedCents":1400000,"budgetSpentCents":920000,"linkedReceipt":"OR-2026-032","timeline":"21 Sep 2026–10 Dec 2026","sdgs":"SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure","currentStatus":"Ongoing · 68% · Update 10 Dec 2026","accomplishment":[{"value":"10","label":"portfolio workstations configured"},{"value":"2","label":"portfolio clinics scheduled"},{"value":"1","label":"accessible starter kit published"}],"photos":["Portfolio workstation setup","Accessibility audit","Clinic facilitation"],"documents":[{"id":"LIQ-2026-032","label":"Digital Portfolio Lab progress ledger LIQ-2026-032","filePath":"/documents/LIQ-2026-032.pdf"},{"id":"OR-2026-032","label":"Receipt OR-2026-032","filePath":"/documents/OR-2026-032.pdf"}]}'::jsonb, true),
  ('PROJ-2026-006', 'TERM-2026-2027-FIRST', 'fte-ssc', 'community-teaching-clinic', 'Community Teaching Clinic', 'Proposed', 'A proposed clinic would pair education majors with local teachers for lesson-design support.', '{"description":"A proposed community teaching clinic; the planning allocation funds route mapping and facilitator preparation before committee review.","objectives":["Plan three lesson-design clinics","Coordinate six community teacher partners","Measure referral and follow-up needs"],"owner":"Community Engagement Committee","budgetPlannedCents":1200000,"budgetSpentCents":780000,"linkedReceipt":"OR-2026-031","timeline":"03 Nov 2026–12 Dec 2026","sdgs":"SDG 3 · Good Health and Well-being · SDG 4 · Quality Education","currentStatus":"Proposed · planning spend recorded · Review scheduled 11 Dec 2026","accomplishment":[{"value":"3","label":"clinic sessions planned"},{"value":"6","label":"teacher partners mapped"}],"photos":["Clinic route plan","Facilitator briefing","Lesson-design agenda"],"documents":[{"id":"LIQ-2026-031","label":"Community Teaching Clinic planning ledger LIQ-2026-031","filePath":"/documents/LIQ-2026-031.pdf"},{"id":"OR-2026-031","label":"Receipt OR-2026-031","filePath":"/documents/OR-2026-031.pdf"}]}'::jsonb, true),
  ('PROJ-2026-007', 'TERM-2026-2027-FIRST', 'fte-ssc', 'student-accessibility-wayfinding', 'Student Accessibility Wayfinding', 'Completed', 'Clearer room signs and accessible routes now guide students through shared learning spaces.', '{"description":"An accessibility improvement that refreshed room signs, route markers, and tactile wayfinding across shared learning spaces.","objectives":["Install accessible room and route signs","Audit five high-traffic learning paths","Publish a maintenance handoff checklist"],"owner":"Student Services Committee","budgetPlannedCents":510000,"budgetSpentCents":510000,"linkedReceipt":"OR-2026-030","timeline":"28 Oct 2026–25 Nov 2026","sdgs":"SDG 10 · Reduced Inequalities · SDG 11 · Sustainable Cities and Communities","currentStatus":"Completed · 100% · Reported 25 Nov 2026","accomplishment":[{"value":"26","label":"accessible signs installed"},{"value":"5","label":"learning paths audited"},{"value":"1","label":"maintenance checklist published"}],"photos":["Route audit","Signage installation","Accessibility walkthrough"],"documents":[{"id":"LIQ-2026-030","label":"Accessibility Wayfinding completion ledger LIQ-2026-030","filePath":"/documents/LIQ-2026-030.pdf"},{"id":"OR-2026-030","label":"Receipt OR-2026-030","filePath":"/documents/OR-2026-030.pdf"}]}'::jsonb, true),
  ('PROJ-2026-008', 'TERM-2026-2027-FIRST', 'fte-ssc', 'practice-teaching-exchange', 'Practice Teaching Exchange', 'Ongoing', 'An exchange program is pairing student teachers across sections for supervised lesson feedback.', '{"description":"A phased exchange of supervised teaching observations and lesson-feedback sessions; the current allocation supports facilitator scheduling and transport.","objectives":["Coordinate four cross-section lesson exchanges","Train 16 peer observers","Publish a shared feedback rubric"],"owner":"Academic Affairs Committee","budgetPlannedCents":1800000,"budgetSpentCents":1150000,"linkedReceipt":"OR-2026-029","timeline":"04 Nov 2026–12 Dec 2026","sdgs":"SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals","currentStatus":"Ongoing · 64% · Update 12 Dec 2026","accomplishment":[{"value":"4","label":"lesson exchanges scheduled"},{"value":"16","label":"peer observers briefed"},{"value":"1","label":"feedback rubric drafted"}],"photos":["Exchange scheduling","Observer briefing","Lesson feedback review"],"documents":[{"id":"LIQ-2026-029","label":"Practice Teaching Exchange planning ledger LIQ-2026-029","filePath":"/documents/LIQ-2026-029.pdf"},{"id":"OR-2026-029","label":"Receipt OR-2026-029","filePath":"/documents/OR-2026-029.pdf"}]}'::jsonb, true),
  ('PROJ-2025-SECOND-001', 'TERM-2025-2026-SECOND', 'fte-ssc', 'peer-tutoring-circles', 'Peer Tutoring Circles', 'Completed', 'Peer tutors supported reading and lesson-planning practice.', '{"description":"A peer-led tutoring series for education majors preparing lesson plans.","objectives":["Support weekly tutoring circles","Share lesson-planning strategies"],"owner":"Student Support Committee","budgetPlannedCents":1250000,"budgetSpentCents":1250000,"linkedReceipt":"OR-2026-SECOND-01","timeline":"20 Jan 2026–14 Feb 2026","sdgs":"SDG 4 · Quality Education · SDG 10 · Reduced Inequalities","currentStatus":"Completed · 100% · Reported 14 Feb 2026","accomplishment":[{"value":"6","label":"tutoring circles completed"}],"photos":["Tutor orientation","Circle session"],"documents":[{"id":"PR-SECOND-001","label":"Completion report PR-SECOND-001","filePath":"/documents/PR-SECOND-001.pdf"},{"id":"RS-SECOND-001","label":"Resolution RS-SECOND-001","filePath":"/documents/RS-SECOND-001.pdf"},{"id":"OR-2026-SECOND-01","label":"Receipt OR-2026-SECOND-01","filePath":"/documents/OR-2026-SECOND-01.pdf"}]}'::jsonb, true),
  ('PROJ-2025-SECOND-002', 'TERM-2025-2026-SECOND', 'fte-ssc', 'resource-exchange-network', 'Resource Exchange Network', 'Ongoing', 'A shared catalog connected course-material exchanges across sections.', '{"description":"A shared catalog for exchanging reusable course materials across sections.","objectives":["Catalog shared materials","Coordinate section-level exchanges"],"owner":"Academic Affairs Committee","budgetPlannedCents":1400000,"budgetSpentCents":1100000,"linkedReceipt":"OR-2026-SECOND-03","timeline":"02 Mar 2026–12 Apr 2026","sdgs":"SDG 4 · Quality Education · SDG 12 · Responsible Consumption and Production","currentStatus":"Ongoing · 79% · Update 12 Apr 2026","accomplishment":[{"value":"9","label":"course catalogs indexed"}],"photos":["Cataloging session"],"documents":[{"id":"PR-SECOND-002","label":"Progress report PR-SECOND-002","filePath":"/documents/PR-SECOND-002.pdf"},{"id":"RS-SECOND-002","label":"Resolution RS-SECOND-002","filePath":"/documents/RS-SECOND-002.pdf"},{"id":"OR-2026-SECOND-03","label":"Receipt OR-2026-SECOND-03","filePath":"/documents/OR-2026-SECOND-03.pdf"}]}'::jsonb, true),
  ('PROJ-2025-SECOND-003', 'TERM-2025-2026-SECOND', 'fte-ssc', 'community-reading-caravan', 'Community Reading Caravan', 'Proposed', 'A proposed outreach series for nearby elementary learners.', '{"description":"A proposed outreach series pairing education majors with reading volunteers.","objectives":["Plan four reading stops","Coordinate volunteer facilitators"],"owner":"Community Engagement Committee","budgetPlannedCents":1500000,"budgetSpentCents":1000000,"linkedReceipt":"OR-2026-SECOND-04","timeline":"20 Apr 2026–16 May 2026","sdgs":"SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals","currentStatus":"Proposed · planning spend recorded · Committee review 16 May 2026","accomplishment":[{"value":"4","label":"reading stops planned"}],"photos":["Outreach route plan"],"documents":[{"id":"PR-SECOND-003","label":"Proposal brief PR-SECOND-003","filePath":"/documents/PR-SECOND-003.pdf"},{"id":"RS-SECOND-003","label":"Resolution RS-SECOND-003","filePath":"/documents/RS-SECOND-003.pdf"},{"id":"OR-2026-SECOND-04","label":"Receipt OR-2026-SECOND-04","filePath":"/documents/OR-2026-SECOND-04.pdf"}]}'::jsonb, true),
  ('PROJ-2025-MIDYEAR-001', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', 'learning-commons-reading-kits', 'Learning Commons Reading Kits', 'Completed', 'Three reading carts gave midyear learners a ready set of core texts.', '{"description":"Three reading carts stocked shared texts for practice-teaching classes.","objectives":["Stock three reading carts","Catalogue shared titles"],"owner":"Learning Access Committee","budgetPlannedCents":1180000,"budgetSpentCents":1180000,"linkedReceipt":"OR-2026-MY-001","timeline":"04 Jun 2026–24 Jun 2026","sdgs":"SDG 4 · Quality Education · SDG 12 · Responsible Consumption and Production","currentStatus":"Completed · 100% · Reported 24 Jul 2026","accomplishment":[{"value":"3","label":"reading carts stocked"},{"value":"186","label":"titles catalogued"}],"photos":["Cart assembly","Cataloguing session"],"documents":[{"id":"PR-MY-001","label":"Completion report PR-MY-001","filePath":"/documents/PR-MY-001.pdf"},{"id":"RS-MY-001","label":"Resolution RS-MY-001","filePath":"/documents/RS-MY-001.pdf"},{"id":"OR-2026-MY-001","label":"Receipt OR-2026-MY-001","filePath":"/documents/OR-2026-MY-001.pdf"},{"id":"LIQ-2026-MY-001","label":"Liquidation LIQ-2026-MY-001","filePath":"/documents/LIQ-2026-MY-001.pdf"}]}'::jsonb, true),
  ('PROJ-2025-MIDYEAR-002', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', 'microteaching-clinic', 'Microteaching Clinic', 'Ongoing', 'Practice-teaching teams are refining short lessons with peer feedback.', '{"description":"A clinic where practice-teaching teams rehearse lessons and review them together.","objectives":["Run five lesson clinics","Record peer feedback"],"owner":"Academic Affairs Committee","budgetPlannedCents":1200000,"budgetSpentCents":925000,"linkedReceipt":"OR-2026-MY-002","timeline":"15 Jun 2026–22 Jul 2026","sdgs":"SDG 3 · Good Health and Well-being · SDG 4 · Quality Education","currentStatus":"Ongoing · 77% · Update 22 Jul 2026","accomplishment":[{"value":"4","label":"lesson clinics completed"}],"photos":["Lesson rehearsal","Peer review"],"documents":[{"id":"PR-MY-002","label":"Progress report PR-MY-002","filePath":"/documents/PR-MY-002.pdf"},{"id":"MEMO-MY-001","label":"Memorandum MEMO-MY-001","filePath":"/documents/MEMO-MY-001.pdf"},{"id":"OR-2026-MY-002","label":"Receipt OR-2026-MY-002","filePath":"/documents/OR-2026-MY-002.pdf"},{"id":"LIQ-2026-MY-002","label":"Liquidation LIQ-2026-MY-002","filePath":"/documents/LIQ-2026-MY-002.pdf"}]}'::jsonb, true),
  ('PROJ-2025-MIDYEAR-003', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', 'peer-mentor-workshop', 'Peer Mentor Workshop', 'Proposed', 'A proposed workshop pairs incoming mentors with experienced facilitators.', '{"description":"A proposed workshop to align peer mentors on listening, referral, and facilitation.","objectives":["Plan two mentor workshops","Prepare a shared facilitation guide"],"owner":"Student Engagement Committee","budgetPlannedCents":960000,"budgetSpentCents":640000,"linkedReceipt":"OR-2026-MY-003","timeline":"01 Jul 2026–29 Jul 2026","sdgs":"SDG 4 · Quality Education · SDG 10 · Reduced Inequalities","currentStatus":"Proposed · review scheduled 29 Jul 2026","accomplishment":[{"value":"18","label":"mentors in planning cohort"}],"photos":["Workshop outline","Facilitator briefing"],"documents":[{"id":"PR-MY-003","label":"Proposal brief PR-MY-003","filePath":"/documents/PR-MY-003.pdf"},{"id":"RS-MY-003","label":"Resolution RS-MY-003","filePath":"/documents/RS-MY-003.pdf"},{"id":"OR-2026-MY-003","label":"Receipt OR-2026-MY-003","filePath":"/documents/OR-2026-MY-003.pdf"},{"id":"LIQ-2026-MY-003","label":"Liquidation LIQ-2026-MY-003","filePath":"/documents/LIQ-2026-MY-003.pdf"}]}'::jsonb, true),
  ('PROJ-2025-MIDYEAR-004', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', 'community-learning-link', 'Community Learning Link', 'Ongoing', 'Education volunteers are preparing a short learning visit with a partner class.', '{"description":"A small learning visit that connects education volunteers with a partner class.","objectives":["Prepare one learning visit","Coordinate volunteer roles"],"owner":"Community Engagement Committee","budgetPlannedCents":1000000,"budgetSpentCents":760000,"linkedReceipt":"OR-2026-MY-004","timeline":"10 Jul 2026–31 Jul 2026","sdgs":"SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals","currentStatus":"Ongoing · 68% · Update 31 Jul 2026","accomplishment":[{"value":"1","label":"partner class confirmed"}],"photos":["Visit plan","Volunteer briefing"],"documents":[{"id":"PR-MY-004","label":"Progress report PR-MY-004","filePath":"/documents/PR-MY-004.pdf"},{"id":"MIN-MY-001","label":"Meeting minutes MIN-MY-001","filePath":"/documents/MIN-MY-001.pdf"},{"id":"OR-2026-MY-004","label":"Receipt OR-2026-MY-004","filePath":"/documents/OR-2026-MY-004.pdf"},{"id":"LIQ-2026-MY-004","label":"Liquidation LIQ-2026-MY-004","filePath":"/documents/LIQ-2026-MY-004.pdf"}]}'::jsonb, true),
  ('PROJ-2025-MIDYEAR-005', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', 'open-records-access-pack', 'Open Records Access Pack', 'Completed', 'A compact records pack makes the council''s midyear evidence easier to browse.', '{"description":"A records pack that groups the midyear resolutions, minutes, and financial evidence.","objectives":["Index midyear evidence","Print an accessible reference pack"],"owner":"Documentation Committee","budgetPlannedCents":445000,"budgetSpentCents":445000,"linkedReceipt":"OR-2026-MY-005","timeline":"20 Jul 2026–28 Jul 2026","sdgs":"SDG 16 · Peace, Justice and Strong Institutions","currentStatus":"Completed · 100% · Reported 31 Jul 2026","accomplishment":[{"value":"24","label":"records indexed"}],"photos":["Index review","Reference pack"],"documents":[{"id":"PR-MY-005","label":"Completion report PR-MY-005","filePath":"/documents/PR-MY-005.pdf"},{"id":"RS-MY-005","label":"Resolution RS-MY-005","filePath":"/documents/RS-MY-005.pdf"},{"id":"OR-2026-MY-005","label":"Receipt OR-2026-MY-005","filePath":"/documents/OR-2026-MY-005.pdf"},{"id":"LIQ-2026-MY-005","label":"Liquidation LIQ-2026-MY-005","filePath":"/documents/LIQ-2026-MY-005.pdf"},{"id":"FR-2025-26-MIDYEAR","label":"Financial report FR-2025-26-MIDYEAR","filePath":"/documents/FR-2025-26-MIDYEAR.pdf"}]}'::jsonb, true)
-- Conflict target is the primary key, deliberately, not a bare ON CONFLICT:
-- this table also carries unique (term_id, slug), and a bare target would
-- swallow a slug collision as silently as a re-apply.
on conflict (id) do nothing;

-- ---------------------------------------------------------------- events
-- CURRENT_EVENTS + HISTORICAL_EVENTS (src/domain/events-fixture.ts). cover is a
-- repository-local path already validated by validateEvent
-- (src/domain/events.ts:33); article is the two-section story jsonb.
--
-- EXTRA IMAGES: the public board renders one cover per event (events.cover),
-- which is the shape src/domain/events.ts CouncilEvent and
-- src/domain/live-public-board.ts still read. When PUBD lands multi-image
-- support, add the columns here in one step with the same do-nothing shape,
-- e.g. `alter table public.events add column gallery jsonb not null default
-- '[]'::jsonb;` and seed gallery with the -1/-2/-3 siblings already in
-- public/images/projects/. Nothing else in this file needs to change.
-- published is set EXPLICITLY, never left to the column default: since
-- 20261004000001_admin_events the default is false, so an insert that omits
-- it would write four public fixture events that anon cannot read.
insert into public.events
  (id, term_id, council_id, slug, title, event_date, location, summary, cover, image_description, article, published)
values
  ('EVT-2026-003', 'TERM-2026-2027-FIRST', 'fte-ssc', 'future-teachers-learning-day', 'Future Teachers’ Learning Day', '2026-09-03'::date, 'FTE Learning Commons', 'An afternoon of practice lessons, peer feedback, and ideas for a more inclusive classroom.', '/images/projects/community-teaching-clinic-cover.jpg', 'Students gathered for a classroom learning workshop', '[{"heading":"Learning by teaching","paragraphs":["Future teachers worked in small groups to plan and deliver short lessons. Each group tried a different way to explain a familiar topic, from visual prompts to guided discussion.","Peers took turns as learners and observers. Feedback focused on clear instructions, time for questions, and ways to include students who need additional support."]},{"heading":"Ideas to take into practice","paragraphs":["The closing discussion brought together lesson plans and reflections from the afternoon. Students shared what they would keep, what they would change, and what they wanted to test during their next teaching demonstration."]}]'::jsonb, true),
  ('EVT-2026-002', 'TERM-2026-2027-FIRST', 'fte-ssc', 'reading-corners-open-house', 'Reading Corners Open House', '2026-08-27'::date, 'FTE Reading Room', 'Students explored the new reading corners and shared the books and resources they want to see next.', '/images/projects/project-basa-cover.jpg', 'A bright reading room with students, shelves and shared reading tables', '[{"heading":"A room for shared learning","paragraphs":["The open house welcomed students into the reading corners for a relaxed afternoon of reading and conversation. Volunteers introduced the available materials and helped visitors find a place to study together.","Students left suggestions for future additions, including practice-teaching references, accessible learning materials, and books for younger readers."]},{"heading":"Keeping the space useful","paragraphs":["The council gathered the suggestions into a reading-room wish list. The next step is to review available resources and identify which requests can be supported within the semester."]}]'::jsonb, true),
  ('EVT-2026-001', 'TERM-2026-2027-FIRST', 'fte-ssc', 'peer-mentors-workshop', 'Peer Mentors Workshop', '2026-08-18'::date, 'FTE Seminar Room', 'Student volunteers practised listening, welcoming new classmates, and knowing when to ask for help.', '/images/projects/peer-mentor-workshop-cover.jpg', 'Students working together around tables in a workshop space', '[{"heading":"Starting with a conversation","paragraphs":["Student volunteers explored the everyday questions that can make a first semester difficult. Groups practised welcoming conversations and discussed how to offer help without making assumptions about a classmate’s needs."]},{"heading":"Support with clear boundaries","paragraphs":["The workshop distinguished peer support from professional advice. Mentors discussed how to help students find the appropriate campus office and how to respect privacy when someone shares a concern.","Volunteers finished by planning small-group introductions for incoming students and agreeing on a simple way to collect feedback after each session."]}]'::jsonb, true),
  ('EVT-2026-H01', 'TERM-2025-2026-SECOND', 'fte-ssc', 'practice-teaching-reflections', 'Practice Teaching Reflections', '2026-05-15'::date, 'FTE Seminar Room', 'A semester-end conversation about the lessons student teachers learned in the classroom.', '/images/projects/practice-teaching-exchange-cover.jpg', 'Student teachers sharing their classroom experiences', '[{"heading":"Making room for reflection","paragraphs":["Student teachers brought one classroom experience to discuss with their peers. The conversation covered lesson preparation, adapting activities, and building confidence when a lesson does not go as planned.","The group collected practical suggestions for the next cohort, with an emphasis on asking for feedback early and taking time to reflect after each teaching day."]}]'::jsonb, true)
-- Conflict target is the primary key on purpose. A bare ON CONFLICT would
-- also swallow a unique (term_id, slug) collision, which for a demo seed is
-- a real divergence that must be loud, not a re-apply to shrug off.
on conflict (id) do nothing;

-- ---------------------------------------------------------------- event images
-- 20261004000001_admin_events introduced the ordered image list. One row per
-- event here: position 0, the cover, marked is_cover so the partial unique
-- index event_images_one_cover holds. alt reuses the event's own image
-- description, so no accessibility text is invented.
insert into public.event_images (event_id, position, src, alt, caption, is_cover)
values
  ('EVT-2026-003', 0, '/images/projects/community-teaching-clinic-cover.jpg', 'Students gathered for a classroom learning workshop', '', true),
  ('EVT-2026-002', 0, '/images/projects/project-basa-cover.jpg', 'A bright reading room with students, shelves and shared reading tables', '', true),
  ('EVT-2026-001', 0, '/images/projects/peer-mentor-workshop-cover.jpg', 'Students working together around tables in a workshop space', '', true),
  ('EVT-2026-H01', 0, '/images/projects/practice-teaching-exchange-cover.jpg', 'Student teachers sharing their classroom experiences', '', true)
on conflict (event_id, position) do nothing;

-- Demo galleries mirror events-fixture.ts. These are demonstration images;
-- their alt text describes the image rather than asserting event provenance.
insert into public.event_images(event_id, position, src, alt, caption, is_cover)
select e.id, image.position, image.src, image.alt, image.caption, false
from public.events e cross join (values
  (1, '/images/projects/peer-mentor-workshop-cover.jpg', 'Students working together around workshop tables', 'Peer learning'),
  (2, '/images/projects/project-basa-cover.jpg', 'Students reading together in the reading room', 'Shared learning space')
) as image(position, src, alt, caption)
where e.id in ('EVT-2026-003','EVT-2026-002','EVT-2026-001','EVT-2026-H01')
on conflict (event_id, position) do nothing;

-- Caption each demo cover with its event title so the public gallery row reads
-- evenly. Only empty demo captions change; an admin-written caption is kept.
update public.event_images i
set caption = e.title
from public.events e
where i.event_id = e.id
  and i.is_cover
  and i.caption = ''
  and e.id in ('EVT-2026-003','EVT-2026-002','EVT-2026-001','EVT-2026-H01');

-- ---------------------------------------------------------------- meetings
-- One meeting per publication row. The fixtures give only an id and a date
-- label, so label carries that label verbatim and title/meeting_type use the
-- admin fixture convention (src/server/admin/sandbox-store.ts:244-252: "Council
-- meeting" / "Regular"). location, time_label and agenda stay empty because no
-- fixture states them - they are listed as a gap in report-v3-SEED.md.
insert into public.meetings
  (id, term_id, council_id, meeting_date, label, title, meeting_type, agenda)
values
  ('M-2026-FIRST-1', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-08-31'::date, '31 Aug 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-2', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-09-07'::date, '07 Sep 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-3', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-09-14'::date, '14 Sep 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-4', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-09-21'::date, '21 Sep 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-5', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-09-28'::date, '28 Sep 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-6', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-10-05'::date, '05 Oct 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-7', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-10-12'::date, '12 Oct 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-8', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-10-19'::date, '19 Oct 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-9', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-10-26'::date, '26 Oct 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-FIRST-10', 'TERM-2026-2027-FIRST', 'fte-ssc', '2026-11-02'::date, '02 Nov 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-1', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-01-10'::date, '10 Jan 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-2', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-01-24'::date, '24 Jan 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-3', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-02-07'::date, '07 Feb 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-4', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-02-21'::date, '21 Feb 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-5', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-03-07'::date, '07 Mar 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-6', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-03-21'::date, '21 Mar 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-7', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-04-04'::date, '04 Apr 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-8', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-04-18'::date, '18 Apr 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2025-SECOND-9', 'TERM-2025-2026-SECOND', 'fte-ssc', '2026-05-02'::date, '02 May 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-1', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-06-05'::date, '05 Jun 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-2', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-06-19'::date, '19 Jun 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-3', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-07-03'::date, '03 Jul 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-4', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-07-10'::date, '10 Jul 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-5', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-07-17'::date, '17 Jul 2026', 'Council meeting', 'Regular', '[]'::jsonb),
  ('M-2026-MIDYEAR-6', 'TERM-2025-2026-MIDYEAR', 'fte-ssc', '2026-07-31'::date, '31 Jul 2026', 'Council meeting', 'Regular', '[]'::jsonb)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- meeting attendance
-- Private attendance. anon and authenticated hold no SELECT grant on
-- meeting_attendance at all (20260928000001_explicit_table_grants.sql), so
-- these rows are never public even for a published meeting.
insert into public.meeting_attendance (meeting_id, officer_id, term_id, status)
values
  ('M-2026-FIRST-1', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-2', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-3', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-4', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-5', 'A', 'TERM-2026-2027-FIRST', 'Late'),
  ('M-2026-FIRST-6', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-7', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-8', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-9', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-10', 'A', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-1', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-2', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-3', 'B', 'TERM-2026-2027-FIRST', 'Excused'),
  ('M-2026-FIRST-4', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-5', 'B', 'TERM-2026-2027-FIRST', 'Late'),
  ('M-2026-FIRST-6', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-7', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-8', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-9', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-10', 'B', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-1', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-2', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-3', 'C', 'TERM-2026-2027-FIRST', 'Late'),
  ('M-2026-FIRST-4', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-5', 'C', 'TERM-2026-2027-FIRST', 'Excused'),
  ('M-2026-FIRST-6', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-7', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-8', 'C', 'TERM-2026-2027-FIRST', 'Unexcused'),
  ('M-2026-FIRST-9', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-10', 'C', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-1', 'D', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-2', 'D', 'TERM-2026-2027-FIRST', 'Late'),
  ('M-2026-FIRST-3', 'D', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-4', 'D', 'TERM-2026-2027-FIRST', 'Excused'),
  ('M-2026-FIRST-5', 'D', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-6', 'D', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-7', 'D', 'TERM-2026-2027-FIRST', 'Unexcused'),
  ('M-2026-FIRST-8', 'D', 'TERM-2026-2027-FIRST', 'Present'),
  ('M-2026-FIRST-9', 'D', 'TERM-2026-2027-FIRST', 'Unexcused'),
  ('M-2025-SECOND-1', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-2', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-3', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-4', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-5', 'H-A', 'TERM-2025-2026-SECOND', 'Late'),
  ('M-2025-SECOND-6', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-7', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-8', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-9', 'H-A', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-1', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-2', 'H-B', 'TERM-2025-2026-SECOND', 'Excused'),
  ('M-2025-SECOND-3', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-4', 'H-B', 'TERM-2025-2026-SECOND', 'Late'),
  ('M-2025-SECOND-5', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-6', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-7', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-8', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-9', 'H-B', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-1', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-2', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-3', 'H-C', 'TERM-2025-2026-SECOND', 'Late'),
  ('M-2025-SECOND-4', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-5', 'H-C', 'TERM-2025-2026-SECOND', 'Unexcused'),
  ('M-2025-SECOND-6', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-7', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-8', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-9', 'H-C', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-1', 'H-D', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-2', 'H-D', 'TERM-2025-2026-SECOND', 'Late'),
  ('M-2025-SECOND-3', 'H-D', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-4', 'H-D', 'TERM-2025-2026-SECOND', 'Excused'),
  ('M-2025-SECOND-5', 'H-D', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-6', 'H-D', 'TERM-2025-2026-SECOND', 'Unexcused'),
  ('M-2025-SECOND-7', 'H-D', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-8', 'H-D', 'TERM-2025-2026-SECOND', 'Present'),
  ('M-2025-SECOND-9', 'H-D', 'TERM-2025-2026-SECOND', 'Unexcused'),
  ('M-2026-MIDYEAR-1', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-2', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-3', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-4', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-5', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Late'),
  ('M-2026-MIDYEAR-6', 'MY-A', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-1', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-2', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Late'),
  ('M-2026-MIDYEAR-3', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-4', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-5', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Excused'),
  ('M-2026-MIDYEAR-6', 'MY-B', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-1', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-2', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-3', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Late'),
  ('M-2026-MIDYEAR-4', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-5', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-6', 'MY-C', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-1', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Excused'),
  ('M-2026-MIDYEAR-2', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-3', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-4', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Late'),
  ('M-2026-MIDYEAR-5', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-6', 'MY-D', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-1', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-2', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Unexcused'),
  ('M-2026-MIDYEAR-3', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-4', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-5', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Present'),
  ('M-2026-MIDYEAR-6', 'MY-E', 'TERM-2025-2026-MIDYEAR', 'Late')
on conflict (meeting_id, officer_id) do nothing;

-- ---------------------------------------------------------------- expenses
-- Published expense publications with integer centavos. Day-month labels
-- ("05 Aug") take their year from the receipt id, the same rule the admin
-- store uses (src/server/admin/sandbox-store.ts:228).
insert into public.expenses
  (term_id, receipt, council_id, description, category, transacted_on, posted_on, amount_cents, file_path, status)
values
  ('TERM-2026-2027-FIRST', 'OR-2026-041', 'fte-ssc', 'Teaching laboratory assessment materials', 'Learning facilities', '2026-08-05'::date, '2026-08-07'::date, 1245000, '/documents/OR-2026-041.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-040', 'fte-ssc', 'Reading corner learning materials', 'Student support', '2026-08-02'::date, '2026-08-04'::date, 1832050, '/documents/OR-2026-040.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-039', 'fte-ssc', 'Peer mentoring planning workshop', 'Student engagement', '2026-08-18'::date, '2026-08-20'::date, 750000, '/documents/OR-2026-039.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-038', 'fte-ssc', 'Campus clean-up supplies', 'Operations', '2026-08-27'::date, '2026-08-29'::date, 527575, '/documents/OR-2026-038.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-037', 'fte-ssc', 'Leadership training transport', 'Training', '2026-09-05'::date, '2026-09-07'::date, 864000, '/documents/OR-2026-037.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-036', 'fte-ssc', 'Council publication printing', 'Communications', '2026-09-18'::date, '2026-09-20'::date, 678955, '/documents/OR-2026-036.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-035', 'fte-ssc', 'Accessibility and lanyard materials', 'Student services', '2026-10-02'::date, '2026-10-04'::date, 412500, '/documents/OR-2026-035.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-034', 'fte-ssc', 'Student support contingency', 'Student support', '2026-10-15'::date, '2026-10-17'::date, 816400, '/documents/OR-2026-034.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-033', 'fte-ssc', 'Learning access toolkit materials', 'Student support', '2026-10-24'::date, '2026-10-26'::date, 640000, '/documents/OR-2026-033.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-032', 'fte-ssc', 'Digital portfolio lab equipment', 'Learning facilities', '2026-09-21'::date, '2026-09-23'::date, 920000, '/documents/OR-2026-032.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-031', 'fte-ssc', 'Community teaching clinic preparation', 'Community engagement', '2026-11-03'::date, '2026-11-05'::date, 780000, '/documents/OR-2026-031.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-030', 'fte-ssc', 'Student accessibility wayfinding materials', 'Student services', '2026-10-28'::date, '2026-10-30'::date, 510000, '/documents/OR-2026-030.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OR-2026-029', 'fte-ssc', 'Practice teaching exchange logistics', 'Training', '2026-11-04'::date, '2026-11-06'::date, 1150000, '/documents/OR-2026-029.pdf', 'Published'),
  ('TERM-2025-2026-SECOND', 'OR-2026-SECOND-01', 'fte-ssc', 'Peer tutoring materials', 'Student support', '2026-03-18'::date, '2026-03-20'::date, 1250000, '/documents/OR-2026-SECOND-01.pdf', 'Published'),
  ('TERM-2025-2026-SECOND', 'OR-2026-SECOND-02', 'fte-ssc', 'Council assembly logistics', 'Events', '2026-04-04'::date, '2026-04-06'::date, 850000, '/documents/OR-2026-SECOND-02.pdf', 'Published'),
  ('TERM-2025-2026-SECOND', 'OR-2026-SECOND-03', 'fte-ssc', 'Resource exchange transport', 'Operations', '2026-04-16'::date, '2026-04-18'::date, 1100000, '/documents/OR-2026-SECOND-03.pdf', 'Published'),
  ('TERM-2025-2026-SECOND', 'OR-2026-SECOND-04', 'fte-ssc', 'Reading caravan materials', 'Community engagement', '2026-05-02'::date, '2026-05-04'::date, 1000000, '/documents/OR-2026-SECOND-04.pdf', 'Published'),
  ('TERM-2025-2026-MIDYEAR', 'OR-2026-MY-001', 'fte-ssc', 'Learning commons reading kits', 'Student support', '2026-06-06'::date, '2026-06-08'::date, 1180000, '/documents/OR-2026-MY-001.pdf', 'Published'),
  ('TERM-2025-2026-MIDYEAR', 'OR-2026-MY-002', 'fte-ssc', 'Microteaching clinic materials', 'Training', '2026-06-18'::date, '2026-06-20'::date, 925000, '/documents/OR-2026-MY-002.pdf', 'Published'),
  ('TERM-2025-2026-MIDYEAR', 'OR-2026-MY-003', 'fte-ssc', 'Peer mentor workshop supplies', 'Student engagement', '2026-07-03'::date, '2026-07-05'::date, 640000, '/documents/OR-2026-MY-003.pdf', 'Published'),
  ('TERM-2025-2026-MIDYEAR', 'OR-2026-MY-004', 'fte-ssc', 'Community learning visit logistics', 'Community engagement', '2026-07-14'::date, '2026-07-16'::date, 760000, '/documents/OR-2026-MY-004.pdf', 'Published'),
  ('TERM-2025-2026-MIDYEAR', 'OR-2026-MY-005', 'fte-ssc', 'Council records and access printing', 'Communications', '2026-07-24'::date, '2026-07-26'::date, 445000, '/documents/OR-2026-MY-005.pdf', 'Published')
on conflict (term_id, receipt) do nothing;

-- ---------------------------------------------------------------- finance documents
-- Published finance publications (FR/LIQ/DOC receipts).
insert into public.finance_documents
  (term_id, id, council_id, title, format, doc_date, file_path, status)
values
  ('TERM-2026-2027-FIRST', 'FR-2026-08-001', 'fte-ssc', 'First Semester Financial Report', 'PDF', '2026-09-18', '/documents/FR-2026-08-001.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-041', 'fte-ssc', 'Teaching Laboratory Assessment Liquidation', 'PDF', '2026-08-07', '/documents/LIQ-2026-041.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'DOC-OR-2026-041', 'fte-ssc', 'Receipt OR-2026-041', 'Image/PDF', '2026-08-07', '/documents/DOC-OR-2026-041.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'FR-2026-10-001', 'fte-ssc', 'October Financial Ledger', 'PDF', '2026-10-31', '/documents/FR-2026-10-001.pdf', 'Archived'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-033', 'fte-ssc', 'Learning Access Toolkit liquidation ledger', 'PDF', '2026-11-28', '/documents/LIQ-2026-033.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-032', 'fte-ssc', 'Digital Portfolio Lab progress ledger', 'PDF', '2026-12-10', '/documents/LIQ-2026-032.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-031', 'fte-ssc', 'Community Teaching Clinic planning ledger', 'PDF', '2026-11-05', '/documents/LIQ-2026-031.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-030', 'fte-ssc', 'Accessibility Wayfinding completion ledger', 'PDF', '2026-11-25', '/documents/LIQ-2026-030.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'LIQ-2026-029', 'fte-ssc', 'Practice Teaching Exchange planning ledger', 'PDF', '2026-12-12', '/documents/LIQ-2026-029.pdf', 'Published'),
  ('TERM-2025-2026-SECOND', 'FR-2025-26-SECOND', 'fte-ssc', 'Second Semester Financial Report AY 2025–2026', 'PDF', '2026-05-22', '/documents/FR-2025-26-SECOND.pdf', 'Archived'),
  ('TERM-2025-2026-SECOND', 'LIQ-2025-26-SECOND', 'fte-ssc', 'Second Semester Disbursement Ledger', 'PDF', '2026-04-06', '/documents/LIQ-2025-26-SECOND.pdf', 'Archived'),
  ('TERM-2025-2026-SECOND', 'DOC-OR-2026-SECOND-01', 'fte-ssc', 'Receipt OR-2026-SECOND-01', 'Image/PDF', '2026-03-20', '/documents/DOC-OR-2026-SECOND-01.pdf', 'Archived'),
  ('TERM-2025-2026-SECOND', 'FR-2025-26-SECOND-ARCHIVE', 'fte-ssc', 'Second Semester Closing Ledger', 'PDF', '2026-05-30', '/documents/FR-2025-26-SECOND-ARCHIVE.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'FR-2025-26-MIDYEAR', 'fte-ssc', 'Midyear Financial Report AY 2025–2026', 'PDF', '2026-07-31', '/documents/FR-2025-26-MIDYEAR.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'LIQ-2026-MY-001', 'fte-ssc', 'Learning Commons Reading Kits Liquidation', 'PDF', '2026-06-08', '/documents/LIQ-2026-MY-001.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'LIQ-2026-MY-002', 'fte-ssc', 'Microteaching Clinic Liquidation', 'PDF', '2026-06-20', '/documents/LIQ-2026-MY-002.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'LIQ-2026-MY-003', 'fte-ssc', 'Peer Mentor Workshop Liquidation', 'PDF', '2026-07-05', '/documents/LIQ-2026-MY-003.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'LIQ-2026-MY-004', 'fte-ssc', 'Community Learning Visit Liquidation', 'PDF', '2026-07-16', '/documents/LIQ-2026-MY-004.pdf', 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'LIQ-2026-MY-005', 'fte-ssc', 'Council Records and Access Printing Ledger', 'PDF', '2026-07-26', '/documents/LIQ-2026-MY-005.pdf', 'Archived')
on conflict (term_id, id) do nothing;

-- ---------------------------------------------------------------- official records
-- Published record publications, plus the one Draft announcement that
-- src/domain/fixture.ts ADMIN_RECORDS carries for the admin demo. The draft
-- row is what makes the draft review queue demonstrable; anon cannot read it
-- because official_records requires status = 'Published'.
--
-- Seven of these rows carry no file_path on purpose. The PUBLIC fixture
-- (public-board-fixture.ts) leaves filePath off those records, and the live
-- reader (src/domain/live-public-board.ts:30-35) only exposes a link when
-- the path matches ^/documents/<name>.pdf$. Inventing a path so the row
-- looked complete would put a dead download link on the public board, so
-- the seed mirrors the public fixture instead: file_path stays NULL and the
-- board renders the record without a link.
insert into public.official_records
  (term_id, id, council_id, title, type, doc_date, file_path, status)
values
  ('TERM-2026-2027-FIRST', 'EO-2026-08-01', 'fte-ssc', 'Executive Order 2026-08-01: Committee Assignments', 'Executive Order', '2026-08-08', '/documents/EO-2026-08-01.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'MIN-2026-09-14', 'fte-ssc', 'Regular Council Meeting Minutes', 'Minutes', '2026-09-15', '/documents/MIN-2026-09-14.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'MEMO-2026-08-02', 'fte-ssc', 'Memorandum: Semester Publishing Schedule', 'Memorandum', '2026-08-18', '/documents/MEMO-2026-08-02.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'PR-CUR-001', 'fte-ssc', 'Project Basa Completion Report', 'Project', '2026-09-04', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'RS-CUR-001', 'fte-ssc', 'Resolution RS-CUR-001: Reading Corner Allocation', 'Resolution', '2026-08-20', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'PR-CUR-002', 'fte-ssc', 'Teaching Laboratory Progress Report', 'Project', '2026-10-30', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'RS-CUR-002', 'fte-ssc', 'Resolution RS-CUR-002: Laboratory Refresh', 'Resolution', '2026-08-22', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'PR-CUR-003', 'fte-ssc', 'Peer Mentoring Hub Proposal Brief', 'Project', '2026-09-12', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'RS-CUR-003', 'fte-ssc', 'Resolution RS-CUR-003: Peer Mentoring Hub', 'Resolution', '2026-09-14', null, 'Published'),
  ('TERM-2026-2027-FIRST', 'OTHER-CUR-001', 'fte-ssc', 'Semester publication index', 'Other', '2026-09-20', null, 'Published'),
  ('TERM-2025-2026-SECOND', 'RS-SECOND-001', 'fte-ssc', 'Resolution: Peer Tutoring Circles', 'Resolution', '2026-01-18', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'EO-SECOND-001', 'fte-ssc', 'Executive Order: Committee Assignments', 'Executive Order', '2026-01-10', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'MIN-SECOND-001', 'fte-ssc', 'Second Semester Council Minutes', 'Minutes', '2026-02-08', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'MEMO-SECOND-001', 'fte-ssc', 'Memorandum: Resource Exchange Schedule', 'Memorandum', '2026-03-02', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'PR-SECOND-001', 'fte-ssc', 'Peer Tutoring Circles Completion Report', 'Project', '2026-02-14', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'PR-SECOND-002', 'fte-ssc', 'Resource Exchange Network Progress Report', 'Project', '2026-04-12', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'RS-SECOND-002', 'fte-ssc', 'Resolution: Resource Exchange Network', 'Resolution', '2026-03-04', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'PR-SECOND-003', 'fte-ssc', 'Community Reading Caravan Proposal Brief', 'Project', '2026-05-16', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'RS-SECOND-003', 'fte-ssc', 'Resolution: Community Reading Caravan', 'Resolution', '2026-04-22', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'OTHER-SECOND-001', 'fte-ssc', 'Second Semester archive index', 'Other', '2026-05-30', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'EO-MY-001', 'fte-ssc', 'Executive Order: Midyear committee assignments', 'Executive Order', '2026-06-03', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'RS-MY-001', 'fte-ssc', 'Resolution: Learning Commons Reading Kits', 'Resolution', '2026-06-08', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'MEMO-MY-001', 'fte-ssc', 'Memorandum: Microteaching Clinic schedule', 'Memorandum', '2026-06-18', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'RS-MY-003', 'fte-ssc', 'Resolution: Peer Mentor Workshop plan', 'Resolution', '2026-07-03', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'MIN-MY-001', 'fte-ssc', 'Midyear council meeting minutes', 'Minutes', '2026-07-10', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'RS-MY-005', 'fte-ssc', 'Resolution: Open Records Access Pack', 'Resolution', '2026-07-20', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'PR-MY-001', 'fte-ssc', 'Learning Commons Reading Kits completion report', 'Project', '2026-07-24', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'PR-MY-002', 'fte-ssc', 'Microteaching Clinic progress report', 'Project', '2026-07-22', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'PR-MY-003', 'fte-ssc', 'Peer Mentor Workshop proposal brief', 'Project', '2026-07-29', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'PR-MY-004', 'fte-ssc', 'Community Learning Link progress report', 'Project', '2026-07-31', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'PR-MY-005', 'fte-ssc', 'Open Records Access Pack completion report', 'Project', '2026-07-28', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'OTHER-MY-001', 'fte-ssc', 'Midyear publication index', 'Other', '2026-07-31', null, 'Archived'),
  ('TERM-2026-2027-FIRST', 'ANN-2026-08-001', 'fte-ssc', 'First-year orientation announcement', 'Announcement', '2026-08-08', '/documents/ANN-2026-08-001.pdf', 'Draft')
on conflict (term_id, id) do nothing;

-- ---------------------------------------------------------------- reports
-- Published report publications, plus the admin-fixture rows the public
-- publications do not carry.
insert into public.reports
  (term_id, id, council_id, title, type, doc_date, file_path, status)
values
  ('TERM-2026-2027-FIRST', 'AR-2026-27', 'fte-ssc', 'Annual Accomplishment Report AY 2026–2027', 'Annual Report', '2026-09-10', '/documents/AR-2026-27.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'AFR-2026-27', 'fte-ssc', 'Annual Financial Report AY 2026–2027', 'Financial Report', '2026-09-12', '/documents/AFR-2026-27.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'SP-2026-27', 'fte-ssc', 'Strategic Plan AY 2026–2027', 'Strategic Plan', '2026-08-15', '/documents/SP-2026-27.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'TR-2026-27', 'fte-ssc', 'Transparency Report AY 2026–2027', 'Transparency Report', '2026-09-18', '/documents/TR-2026-27.pdf', 'Published'),
  ('TERM-2026-2027-FIRST', 'OTHER-REPORT-CUR-001', 'fte-ssc', 'Semester evidence index', 'Evidence Index', '2026-09-20', null, 'Published'),
  ('TERM-2025-2026-SECOND', 'AR-SECOND-001', 'fte-ssc', 'Annual Accomplishment Report AY 2025–2026', 'Annual Report', '2026-05-22', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'AFR-SECOND-001', 'fte-ssc', 'Annual Financial Report AY 2025–2026', 'Financial Report', '2026-05-23', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'SP-SECOND-001', 'fte-ssc', 'Strategic Plan AY 2025–2026', 'Strategic Plan', '2026-01-12', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'TR-SECOND-001', 'fte-ssc', 'Transparency Report AY 2025–2026', 'Transparency Report', '2026-05-30', null, 'Archived'),
  ('TERM-2025-2026-SECOND', 'OTHER-REPORT-SECOND-001', 'fte-ssc', 'Second Semester evidence index', 'Evidence Index', '2026-05-30', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'SP-MY-001', 'fte-ssc', 'Midyear operating plan AY 2025–2026', 'Strategic Plan', '2026-06-05', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'AR-MY-001', 'fte-ssc', 'Midyear accomplishment report AY 2025–2026', 'Annual Report', '2026-07-31', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'AFR-MY-001', 'fte-ssc', 'Midyear financial report AY 2025–2026', 'Financial Report', '2026-07-31', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'TR-MY-001', 'fte-ssc', 'Midyear transparency report AY 2025–2026', 'Transparency Report', '2026-07-31', null, 'Archived'),
  ('TERM-2025-2026-MIDYEAR', 'OTHER-REPORT-MIDYEAR-001', 'fte-ssc', 'Midyear evidence index', 'Evidence Index', '2026-07-31', null, 'Archived'),
  ('TERM-2026-2027-FIRST', 'AC-2026-10-001', 'fte-ssc', 'Officer Attendance — October 2026', 'Attendance', '2026-11-02', '/documents/AC-2026-10-001.pdf', 'Published')
on conflict (term_id, id) do nothing;

-- ---------------------------------------------------------------- messages
-- Three sample messages (src/domain/fixture.ts MESSAGES). Anonymous senders
-- keep sender_email null, which is what the feedback form submits. There is
-- no SELECT policy or anon grant on messages, so the inbox stays private.
-- internal_notes starts as an empty array: the fixture has no notes.
insert into public.messages (id, council_id, term_id, sender, topic, message, status, created_at, internal_notes, sender_email)
values
  ('FB-001', 'fte-ssc', 'TERM-2026-2027-FIRST', 'Anonymous', 'Funds', 'Could each report have a download button?', 'New', '2026-09-18T09:10:00+08:00'::timestamptz, '[]'::jsonb, null),
  ('FB-002', 'fte-ssc', 'TERM-2026-2027-FIRST', 'Student correspondent', 'Projects', 'When will the next project update be published?', 'In review', '2026-09-17T15:40:00+08:00'::timestamptz, '[]'::jsonb, null),
  ('FB-003', 'fte-ssc', 'TERM-2026-2027-FIRST', 'Anonymous', 'Records', 'Please add a resolution filter.', 'Resolved', '2026-09-16T11:25:00+08:00'::timestamptz, '[]'::jsonb, null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- admin settings
-- Row that the admin settings toggle reads. allow_corrections stays false,
-- matching the sandbox default (src/server/admin/sandbox-store.ts:296): the
-- corrections queue is hidden until an officer turns it on.
insert into public.admin_settings (council_id)
values ('fte-ssc')
on conflict (council_id) do nothing;

-- Footer statement defaults are installed by the migration. Custom lines survive.

-- 3. The same rule for every other seeded table, checked just before the
-- commit. This file writes nothing outside its own transaction, so a raise
-- here rolls the whole seed back. A row whose key is not one of the demo
-- keys means somebody else's board is already present.
do $$
declare
  foreign_rows integer;
begin
  select count(*) into foreign_rows
  from public.officers t
  where t.term_id || '|' || t.id <> all (array(select unnest('{TERM-2025-2026-MIDYEAR|MY-A,TERM-2025-2026-MIDYEAR|MY-B,TERM-2025-2026-MIDYEAR|MY-C,TERM-2025-2026-MIDYEAR|MY-D,TERM-2025-2026-MIDYEAR|MY-E,TERM-2025-2026-SECOND|H-A,TERM-2025-2026-SECOND|H-B,TERM-2025-2026-SECOND|H-C,TERM-2025-2026-SECOND|H-D,TERM-2026-2027-FIRST|A,TERM-2026-2027-FIRST|B,TERM-2026-2027-FIRST|C,TERM-2026-2027-FIRST|D}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in officers are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.projects t
  where t.id <> all (array(select unnest('{PROJ-2025-MIDYEAR-001,PROJ-2025-MIDYEAR-002,PROJ-2025-MIDYEAR-003,PROJ-2025-MIDYEAR-004,PROJ-2025-MIDYEAR-005,PROJ-2025-SECOND-001,PROJ-2025-SECOND-002,PROJ-2025-SECOND-003,PROJ-2026-001,PROJ-2026-002,PROJ-2026-003,PROJ-2026-004,PROJ-2026-005,PROJ-2026-006,PROJ-2026-007,PROJ-2026-008}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in projects are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.events t
  where t.id <> all (array(select unnest('{EVT-2026-001,EVT-2026-002,EVT-2026-003,EVT-2026-H01}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in events are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.meetings t
  where t.id <> all (array(select unnest('{M-2025-SECOND-1,M-2025-SECOND-2,M-2025-SECOND-3,M-2025-SECOND-4,M-2025-SECOND-5,M-2025-SECOND-6,M-2025-SECOND-7,M-2025-SECOND-8,M-2025-SECOND-9,M-2026-FIRST-1,M-2026-FIRST-10,M-2026-FIRST-2,M-2026-FIRST-3,M-2026-FIRST-4,M-2026-FIRST-5,M-2026-FIRST-6,M-2026-FIRST-7,M-2026-FIRST-8,M-2026-FIRST-9,M-2026-MIDYEAR-1,M-2026-MIDYEAR-2,M-2026-MIDYEAR-3,M-2026-MIDYEAR-4,M-2026-MIDYEAR-5,M-2026-MIDYEAR-6}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in meetings are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.expenses t
  where t.term_id || '|' || t.receipt <> all (array(select unnest('{TERM-2025-2026-MIDYEAR|OR-2026-MY-001,TERM-2025-2026-MIDYEAR|OR-2026-MY-002,TERM-2025-2026-MIDYEAR|OR-2026-MY-003,TERM-2025-2026-MIDYEAR|OR-2026-MY-004,TERM-2025-2026-MIDYEAR|OR-2026-MY-005,TERM-2025-2026-SECOND|OR-2026-SECOND-01,TERM-2025-2026-SECOND|OR-2026-SECOND-02,TERM-2025-2026-SECOND|OR-2026-SECOND-03,TERM-2025-2026-SECOND|OR-2026-SECOND-04,TERM-2026-2027-FIRST|OR-2026-029,TERM-2026-2027-FIRST|OR-2026-030,TERM-2026-2027-FIRST|OR-2026-031,TERM-2026-2027-FIRST|OR-2026-032,TERM-2026-2027-FIRST|OR-2026-033,TERM-2026-2027-FIRST|OR-2026-034,TERM-2026-2027-FIRST|OR-2026-035,TERM-2026-2027-FIRST|OR-2026-036,TERM-2026-2027-FIRST|OR-2026-037,TERM-2026-2027-FIRST|OR-2026-038,TERM-2026-2027-FIRST|OR-2026-039,TERM-2026-2027-FIRST|OR-2026-040,TERM-2026-2027-FIRST|OR-2026-041}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in expenses are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.finance_documents t
  where t.term_id || '|' || t.id <> all (array(select unnest('{TERM-2025-2026-MIDYEAR|FR-2025-26-MIDYEAR,TERM-2025-2026-MIDYEAR|LIQ-2026-MY-001,TERM-2025-2026-MIDYEAR|LIQ-2026-MY-002,TERM-2025-2026-MIDYEAR|LIQ-2026-MY-003,TERM-2025-2026-MIDYEAR|LIQ-2026-MY-004,TERM-2025-2026-MIDYEAR|LIQ-2026-MY-005,TERM-2025-2026-SECOND|DOC-OR-2026-SECOND-01,TERM-2025-2026-SECOND|FR-2025-26-SECOND,TERM-2025-2026-SECOND|FR-2025-26-SECOND-ARCHIVE,TERM-2025-2026-SECOND|LIQ-2025-26-SECOND,TERM-2026-2027-FIRST|DOC-OR-2026-041,TERM-2026-2027-FIRST|FR-2026-08-001,TERM-2026-2027-FIRST|FR-2026-10-001,TERM-2026-2027-FIRST|LIQ-2026-029,TERM-2026-2027-FIRST|LIQ-2026-030,TERM-2026-2027-FIRST|LIQ-2026-031,TERM-2026-2027-FIRST|LIQ-2026-032,TERM-2026-2027-FIRST|LIQ-2026-033,TERM-2026-2027-FIRST|LIQ-2026-041}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in finance_documents are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.official_records t
  where t.term_id || '|' || t.id <> all (array(select unnest('{TERM-2025-2026-MIDYEAR|EO-MY-001,TERM-2025-2026-MIDYEAR|MEMO-MY-001,TERM-2025-2026-MIDYEAR|MIN-MY-001,TERM-2025-2026-MIDYEAR|OTHER-MY-001,TERM-2025-2026-MIDYEAR|PR-MY-001,TERM-2025-2026-MIDYEAR|PR-MY-002,TERM-2025-2026-MIDYEAR|PR-MY-003,TERM-2025-2026-MIDYEAR|PR-MY-004,TERM-2025-2026-MIDYEAR|PR-MY-005,TERM-2025-2026-MIDYEAR|RS-MY-001,TERM-2025-2026-MIDYEAR|RS-MY-003,TERM-2025-2026-MIDYEAR|RS-MY-005,TERM-2025-2026-SECOND|EO-SECOND-001,TERM-2025-2026-SECOND|MEMO-SECOND-001,TERM-2025-2026-SECOND|MIN-SECOND-001,TERM-2025-2026-SECOND|OTHER-SECOND-001,TERM-2025-2026-SECOND|PR-SECOND-001,TERM-2025-2026-SECOND|PR-SECOND-002,TERM-2025-2026-SECOND|PR-SECOND-003,TERM-2025-2026-SECOND|RS-SECOND-001,TERM-2025-2026-SECOND|RS-SECOND-002,TERM-2025-2026-SECOND|RS-SECOND-003,TERM-2026-2027-FIRST|ANN-2026-08-001,TERM-2026-2027-FIRST|EO-2026-08-01,TERM-2026-2027-FIRST|MEMO-2026-08-02,TERM-2026-2027-FIRST|MIN-2026-09-14,TERM-2026-2027-FIRST|OTHER-CUR-001,TERM-2026-2027-FIRST|PR-CUR-001,TERM-2026-2027-FIRST|PR-CUR-002,TERM-2026-2027-FIRST|PR-CUR-003,TERM-2026-2027-FIRST|RS-CUR-001,TERM-2026-2027-FIRST|RS-CUR-002,TERM-2026-2027-FIRST|RS-CUR-003}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in official_records are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.reports t
  where t.term_id || '|' || t.id <> all (array(select unnest('{TERM-2025-2026-MIDYEAR|AFR-MY-001,TERM-2025-2026-MIDYEAR|AR-MY-001,TERM-2025-2026-MIDYEAR|OTHER-REPORT-MIDYEAR-001,TERM-2025-2026-MIDYEAR|SP-MY-001,TERM-2025-2026-MIDYEAR|TR-MY-001,TERM-2025-2026-SECOND|AFR-SECOND-001,TERM-2025-2026-SECOND|AR-SECOND-001,TERM-2025-2026-SECOND|OTHER-REPORT-SECOND-001,TERM-2025-2026-SECOND|SP-SECOND-001,TERM-2025-2026-SECOND|TR-SECOND-001,TERM-2026-2027-FIRST|AC-2026-10-001,TERM-2026-2027-FIRST|AFR-2026-27,TERM-2026-2027-FIRST|AR-2026-27,TERM-2026-2027-FIRST|OTHER-REPORT-CUR-001,TERM-2026-2027-FIRST|SP-2026-27,TERM-2026-2027-FIRST|TR-2026-27}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in reports are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.messages t
  where t.id <> all (array(select unnest('{FB-001,FB-002,FB-003}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in messages are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.event_images t
  where t.event_id <> all (array(select unnest('{EVT-2026-001,EVT-2026-002,EVT-2026-003,EVT-2026-H01}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in event_images are not part of the demo dataset.',
      foreign_rows;
  end if;
  select count(*) into foreign_rows
  from public.meeting_attendance t
  where t.meeting_id || '|' || t.officer_id <> all (array(select unnest('{M-2025-SECOND-1|H-A,M-2025-SECOND-1|H-B,M-2025-SECOND-1|H-C,M-2025-SECOND-1|H-D,M-2025-SECOND-2|H-A,M-2025-SECOND-2|H-B,M-2025-SECOND-2|H-C,M-2025-SECOND-2|H-D,M-2025-SECOND-3|H-A,M-2025-SECOND-3|H-B,M-2025-SECOND-3|H-C,M-2025-SECOND-3|H-D,M-2025-SECOND-4|H-A,M-2025-SECOND-4|H-B,M-2025-SECOND-4|H-C,M-2025-SECOND-4|H-D,M-2025-SECOND-5|H-A,M-2025-SECOND-5|H-B,M-2025-SECOND-5|H-C,M-2025-SECOND-5|H-D,M-2025-SECOND-6|H-A,M-2025-SECOND-6|H-B,M-2025-SECOND-6|H-C,M-2025-SECOND-6|H-D,M-2025-SECOND-7|H-A,M-2025-SECOND-7|H-B,M-2025-SECOND-7|H-C,M-2025-SECOND-7|H-D,M-2025-SECOND-8|H-A,M-2025-SECOND-8|H-B,M-2025-SECOND-8|H-C,M-2025-SECOND-8|H-D,M-2025-SECOND-9|H-A,M-2025-SECOND-9|H-B,M-2025-SECOND-9|H-C,M-2025-SECOND-9|H-D,M-2026-FIRST-10|A,M-2026-FIRST-10|B,M-2026-FIRST-10|C,M-2026-FIRST-1|A,M-2026-FIRST-1|B,M-2026-FIRST-1|C,M-2026-FIRST-1|D,M-2026-FIRST-2|A,M-2026-FIRST-2|B,M-2026-FIRST-2|C,M-2026-FIRST-2|D,M-2026-FIRST-3|A,M-2026-FIRST-3|B,M-2026-FIRST-3|C,M-2026-FIRST-3|D,M-2026-FIRST-4|A,M-2026-FIRST-4|B,M-2026-FIRST-4|C,M-2026-FIRST-4|D,M-2026-FIRST-5|A,M-2026-FIRST-5|B,M-2026-FIRST-5|C,M-2026-FIRST-5|D,M-2026-FIRST-6|A,M-2026-FIRST-6|B,M-2026-FIRST-6|C,M-2026-FIRST-6|D,M-2026-FIRST-7|A,M-2026-FIRST-7|B,M-2026-FIRST-7|C,M-2026-FIRST-7|D,M-2026-FIRST-8|A,M-2026-FIRST-8|B,M-2026-FIRST-8|C,M-2026-FIRST-8|D,M-2026-FIRST-9|A,M-2026-FIRST-9|B,M-2026-FIRST-9|C,M-2026-FIRST-9|D,M-2026-MIDYEAR-1|MY-A,M-2026-MIDYEAR-1|MY-B,M-2026-MIDYEAR-1|MY-C,M-2026-MIDYEAR-1|MY-D,M-2026-MIDYEAR-1|MY-E,M-2026-MIDYEAR-2|MY-A,M-2026-MIDYEAR-2|MY-B,M-2026-MIDYEAR-2|MY-C,M-2026-MIDYEAR-2|MY-D,M-2026-MIDYEAR-2|MY-E,M-2026-MIDYEAR-3|MY-A,M-2026-MIDYEAR-3|MY-B,M-2026-MIDYEAR-3|MY-C,M-2026-MIDYEAR-3|MY-D,M-2026-MIDYEAR-3|MY-E,M-2026-MIDYEAR-4|MY-A,M-2026-MIDYEAR-4|MY-B,M-2026-MIDYEAR-4|MY-C,M-2026-MIDYEAR-4|MY-D,M-2026-MIDYEAR-4|MY-E,M-2026-MIDYEAR-5|MY-A,M-2026-MIDYEAR-5|MY-B,M-2026-MIDYEAR-5|MY-C,M-2026-MIDYEAR-5|MY-D,M-2026-MIDYEAR-5|MY-E,M-2026-MIDYEAR-6|MY-A,M-2026-MIDYEAR-6|MY-B,M-2026-MIDYEAR-6|MY-C,M-2026-MIDYEAR-6|MY-D,M-2026-MIDYEAR-6|MY-E}'::text[])));
  if foreign_rows > 0 then
    raise exception
      'seed-demo.sql refuses to seed over existing content: % row(s) in meeting_attendance are not part of the demo dataset.',
      foreign_rows;
  end if;
end
$$;
commit;

-- Expected row counts after a first run. These are printed from the arrays
-- above when this file is generated, so they cannot drift from the INSERTs,
-- and tests/e2e-live/seed-demo.spec.ts asserts the same numbers against the
-- database (see tmp/admin-loop/council/SEED/test-receipt.md):
--   officers 13, projects 16, events 4,
--   meetings 25, meeting_attendance 105,
--   expenses 22, finance_documents 19,
--   official_records 33, reports 16,
--   messages 3, admin_settings 1.
--
-- Not seeded, and why:
--   admin_accounts  no password hash: an officer sign-in is operator setup,
--                   not demo data, and a seeded hash would publish a credential.
--   admin_secrets   encrypted key vault; nothing to demo, never seeded.
--   admin_audit_log not seeded. It is append-only trigger output and the seed
--                   does produce rows here: a first run fires the audit trigger
--                   on every INSERT plus the term-convergence UPDATEs. Every
--                   one is attributed to actor 'supabase/seed-demo.sql',
--                   because the top of this transaction sets request.headers
--                   with x-admin-actor, which is the header PostgREST would
--                   carry. Without it the trigger falls back to session_user
--                   and every demo row is credited to 'postgres'. That is
--                   expected seed behaviour, and the second run adds none.
--                   If a demo needs a clean audit trail, delete the seed
--                   rows by occurred_at after loading.
--   term_funds holds the fixture inflows and commitments (public_live_data migration).
--
-- Event images: cover is the single image path the app renders
-- (src/domain/live-public-board.ts projectCoverOrEventImage, cover before
-- details.photos), and it names a file that exists under public/images.
-- The event_images blocks above now hold the ordered list 20261004000001
-- introduced: position 0 is the cover, and a disclosed gallery block adds
-- further positions whose assets exist under public/images. To add a real
-- gallery, append rows to the second block rather than editing the first,
-- so the cover stays at position 0 for every event.