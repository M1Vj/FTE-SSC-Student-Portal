-- Seed assertions, run as a role that may read everything (postgres locally,
-- service role in production). Every expected number is a literal copied from
-- the fixture the sandbox already shows, so a changed seed fails here instead
-- of silently shipping a thinner demo board.
--
-- Usage: psql -f assert-seed-demo.sql   (exits non-zero on the first failure)

\set ON_ERROR_STOP on

create or replace function pg_temp.assert_equals(
  label text, expected bigint, actual bigint
) returns void
language plpgsql
as $$
begin
  if expected is distinct from actual then
    raise exception 'FAIL %: expected % but got %', label, expected, actual;
  end if;
  raise notice 'pass % = %', label, actual;
end;
$$;

create or replace function pg_temp.expect_denied(
  label text, statement text
) returns void
language plpgsql
as $$
begin
  -- The CALLER must already have switched to anon (see the `set local role`
  -- below the function). A plpgsql exception block runs its body in a
  -- subtransaction, and a role change made inside one is rolled back when the
  -- block ends, which silently left the rest of this script running as anon.
  execute statement;
  raise exception 'FAIL %: the statement succeeded but must be denied to anon', label;
exception
  when insufficient_privilege then
    raise notice 'pass % denied: %', label, sqlerrm;
  when others then
    -- Only a privilege error counts as "denied". A statement that merely
    -- returned no rows is NOT denied and must fail here, otherwise this probe
    -- would pass on any table whose policy filters everything out.
    raise exception 'FAIL %: expected a privilege error but got %', label, sqlerrm;
end;
$$;

-- anon must be able to execute the statement and receive a known row count.
--
-- The role is set and reset by the CALLER at the top level, never from inside
-- this function: a plpgsql body with an EXCEPTION section runs in a
-- subtransaction, and a role change made there does not survive the
-- subtransaction, so an internal `reset role` silently fails to restore the
-- owner and every later probe would run as the wrong role.
create or replace function pg_temp.expect_count(
  label text, expected bigint, statement text
) returns void
language plpgsql
as $$
declare
  actual bigint;
begin
  execute statement into actual;
  if actual is null then
    -- No result row at all would otherwise read as "0 readable rows" and pass.
    raise exception 'FAIL anon %: the probe returned no row, so it proved nothing', label;
  end if;
  if expected is distinct from actual then
    raise exception 'FAIL anon %: expected % readable rows but got %', label, expected, actual;
  end if;
  raise notice 'pass anon % readable = %', label, actual;
end;
$$;

-- anon must be able to execute the statement and receive ZERO rows: these are
-- tables that carry a SELECT grant and a policy, so the privacy boundary is
-- proven by the row filter, not by a privilege error. The role is set by the
-- caller; see the note on expect_count above.
create or replace function pg_temp.expect_zero(
  label text, statement text
) returns void
language plpgsql
as $$
declare
  actual bigint;
begin
  execute statement into actual;
  if actual is null then
    raise exception 'FAIL anon %: the probe returned no row, so it proved nothing', label;
  end if;
  if actual <> 0 then
    raise exception 'FAIL anon %: expected 0 readable rows but got %', label, actual;
  end if;
  raise notice 'pass anon % not readable', label;
end;
$$;

begin;

-- ---------------------------------------------------------------- totals
select pg_temp.assert_equals('councils', 1, (select count(*) from public.councils));
select pg_temp.assert_equals('academic_terms', 3, (select count(*) from public.academic_terms));
select pg_temp.assert_equals('officers', 13, (select count(*) from public.officers));
select pg_temp.assert_equals('projects', 16, (select count(*) from public.projects));
select pg_temp.assert_equals('events', 4, (select count(*) from public.events));
select pg_temp.assert_equals('event_images', 12, (select count(*) from public.event_images));
select pg_temp.assert_equals('events marked published', 4,
  (select count(*) from public.events where published));
select pg_temp.assert_equals('event cover images', 4,
  (select count(*) from public.event_images where is_cover and position = 0));
select pg_temp.assert_equals('meetings', 25, (select count(*) from public.meetings));
select pg_temp.assert_equals('meeting_attendance', 105, (select count(*) from public.meeting_attendance));
select pg_temp.assert_equals('expenses', 22, (select count(*) from public.expenses));
select pg_temp.assert_equals('finance_documents', 19, (select count(*) from public.finance_documents));
select pg_temp.assert_equals('official_records', 33, (select count(*) from public.official_records));
select pg_temp.assert_equals('reports', 16, (select count(*) from public.reports));
select pg_temp.assert_equals('messages', 3, (select count(*) from public.messages));
select pg_temp.assert_equals('site_settings', 1, (select count(*) from public.site_settings));
select pg_temp.assert_equals('admin_settings', 1, (select count(*) from public.admin_settings));

-- The board must resolve exactly one current term, and it must be the demo term
-- with the fixture opening balance (12,000,000 centavos = PHP 120,000.00).
select pg_temp.assert_equals('is_current terms', 1, (select count(*) from public.academic_terms where is_current));
select pg_temp.assert_equals(
  'current term is the demo term', 1,
  (select count(*) from public.academic_terms where is_current and id = 'TERM-2026-2027-FIRST')
);
select pg_temp.assert_equals(
  'current term opening_cents', 12000000,
  (select opening_cents from public.academic_terms where is_current)
);

-- Terms are split 4 / 5 / 5 by council roster: two terms of four officers and
-- the midyear term of five, exactly as the three publications carry them.
select pg_temp.assert_equals('officers in first term', 4,
  (select count(*) from public.officers where term_id = 'TERM-2026-2027-FIRST'));
select pg_temp.assert_equals('officers in midyear term', 5,
  (select count(*) from public.officers where term_id = 'TERM-2025-2026-MIDYEAR'));

-- Every seeded file path must be a real asset in the app's public/ tree, or the
-- document and cover links on the hosted board would 404 during the demo.
select pg_temp.assert_equals('file_path rows without /documents/ prefix', 0,
  (select count(*) from public.official_records where file_path is not null and file_path !~ '^/documents/[A-Za-z0-9._-]+\.pdf$'));
select pg_temp.assert_equals('finance file_path rows without /documents/ prefix', 0,
  (select count(*) from public.finance_documents where file_path is not null and file_path !~ '^/documents/[A-Za-z0-9._-]+\.pdf$'));
select pg_temp.assert_equals('expense file_path rows without /documents/ prefix', 0,
  (select count(*) from public.expenses where file_path is not null and file_path !~ '^/documents/[A-Za-z0-9._-]+\.pdf$'));
select pg_temp.assert_equals('event covers outside /images/', 0,
  (select count(*) from public.events where cover !~ '^/images/' or cover like '%..%'));

-- No real people: every seeded email must sit on the reserved .example domain,
-- which by RFC 2606 can never resolve to a real mailbox.
select pg_temp.assert_equals('officer emails off .example', 0,
  (select count(*) from public.officers where email <> '' and email !~ '@fte-ssc\.example$'));
select pg_temp.assert_equals('officer emails that are not placeholders', 0,
  (select count(*) from public.officers where email <> '' and email !~ '\.example$'));

-- ---------------------------------------------------------------- anon reads
-- The role is switched at the TOP LEVEL, never inside a helper: a SET LOCAL
-- ROLE issued inside a plpgsql exception block is rolled back with that
-- block's subtransaction, so a helper that sets and resets the role itself
-- silently leaves the session as anon and every later assertion in this file
-- runs as the wrong role.
set local role anon;
select pg_temp.expect_count('councils', 1, 'select count(*) from public.councils');
-- Owner decision 2026-10-04: archived terms and children stay hidden; the
-- older Second Semester is explicitly published to demonstrate switching.
select pg_temp.expect_count('academic_terms', 2, 'select count(*) from public.academic_terms');
select pg_temp.expect_count('projects published', 11, 'select count(*) from public.projects');
select pg_temp.expect_count('expenses published', 17, 'select count(*) from public.expenses');
select pg_temp.expect_count('events', 4, 'select count(*) from public.events');
select pg_temp.expect_count('officers', 8, 'select count(*) from public.officers');
select pg_temp.expect_denied('raw meetings', 'select count(*) from public.meetings');
select pg_temp.expect_count('site_settings', 1, 'select count(*) from public.site_settings');
-- event_images carries no policy of its own, so it inherits the events boundary:
-- the four events from the current and older published terms are visible.
select pg_temp.expect_count('event_images', 12, 'select count(*) from public.event_images');

-- The anon policies now require the PARENT TERM to be published as well as the
-- row's own status (20261004000101_terms_management.sql), so an archived term's
-- content is invisible even when the row itself is Published. These three
-- expectations are therefore the published-TERM slice, not the Published-row
-- slice: finance_documents 8 of 19, official_records 10 of 33, reports 6 of 16.
-- The newly public Second Semester has no Published rows in these three tables.
select pg_temp.expect_count('finance_documents published', 8,
  'select count(*) from public.finance_documents');
select pg_temp.expect_count('official_records published', 10,
  'select count(*) from public.official_records');
select pg_temp.expect_count('reports published', 6,
  'select count(*) from public.reports');
reset role;

-- ---------------------------------------------------------------- private
-- Six tables carry no anon SELECT grant at all, so the honest probe is a
-- privilege error, not a row filter. has_table_privilege is checked FIRST
-- because an empty table would make a bare count(*) probe vacuous.
select pg_temp.assert_equals('anon has no grant on messages', 0,
  (select case when has_table_privilege('anon', 'public.messages', 'SELECT') then 1 else 0 end));
select pg_temp.assert_equals('anon has no grant on meeting_attendance', 0,
  (select case when has_table_privilege('anon', 'public.meeting_attendance', 'SELECT') then 1 else 0 end));
select pg_temp.assert_equals('anon has no grant on admin_settings', 0,
  (select case when has_table_privilege('anon', 'public.admin_settings', 'SELECT') then 1 else 0 end));
select pg_temp.assert_equals('anon has no grant on admin_accounts', 0,
  (select case when has_table_privilege('anon', 'public.admin_accounts', 'SELECT') then 1 else 0 end));
select pg_temp.assert_equals('anon has no grant on admin_secrets', 0,
  (select case when has_table_privilege('anon', 'public.admin_secrets', 'SELECT') then 1 else 0 end));
select pg_temp.assert_equals('anon has no grant on admin_audit_log', 0,
  (select case when has_table_privilege('anon', 'public.admin_audit_log', 'SELECT') then 1 else 0 end));
-- The six tables below carry no anon SELECT grant at all, so a probe as
-- anon must fail with a privilege error. The role is set and reset at the
-- top level: SET LOCAL inside a plpgsql exception block is reverted when
-- the block's subtransaction ends, which would leave the remaining
-- assertions running as the wrong role.
set local role anon;
select pg_temp.expect_denied('messages', 'select count(*) from public.messages');
select pg_temp.expect_denied('meeting_attendance', 'select count(*) from public.meeting_attendance');
select pg_temp.expect_denied('admin_settings', 'select count(*) from public.admin_settings');
select pg_temp.expect_denied('admin_accounts', 'select count(*) from public.admin_accounts');
select pg_temp.expect_denied('admin_secrets', 'select count(*) from public.admin_secrets');
select pg_temp.expect_denied('admin_audit_log', 'select count(*) from public.admin_audit_log');
reset role;
set local role anon;
select pg_temp.expect_zero('draft official record',
  $$select count(*) from public.official_records where status <> 'Published'$$);
select pg_temp.expect_zero('archived official record',
  $$select count(*) from public.official_records where status = 'Archived'$$);
select pg_temp.expect_zero('archived finance document',
  $$select count(*) from public.finance_documents where status <> 'Published'$$);
select pg_temp.expect_zero('unpublished expense',
  $$select count(*) from public.expenses where status <> 'Published'$$);
select pg_temp.expect_zero('unpublished project',
  $$select count(*) from public.projects where not published$$);
reset role;

-- The draft is a privacy decision, not a missing row: it must exist and be
-- readable by the service role, otherwise the demo's draft queue is empty for a
-- reason this seed introduced.
select pg_temp.assert_equals('draft rows present for the admin queue', 1,
  (select count(*) from public.official_records where status = 'Draft'));

-- LIVEFIX real copy and public ledger assertions.
select pg_temp.assert_equals('real council site copy', 1, (select count(*) from public.site_settings
 where board_title = 'FTE SSC Student Portal' and current_term = 'First Semester'
 and tagline = 'Student Portal'
 and footer_quote = 'Transparency Creates Trust. Accountability Builds Leadership.'
 and footer_statement_line1 = 'Transparency creates' and footer_statement_line2 = 'trust.'
 and footer_statement_line3 = 'Accountability builds' and footer_statement_line4 = 'leadership.'));
select pg_temp.assert_equals('no old public seed/local placeholder', 0,
 (select count(*) from public.site_settings where board_title ~* '(seed|local)' or current_term ~* '(seed|local)'
 or tagline ~* '(seed|local)' or footer_quote ~* '(seed|local)' or announcement_title ~* '(seed|local)' or announcement_body ~* '(seed|local)'));
select pg_temp.assert_equals('ledger rows',3,(select count(*) from public.term_funds));
select pg_temp.assert_equals('current balance reconciles',823520,
 (select t.opening_cents + f.inflow_cents - f.committed_cents -
 (select sum(amount_cents)::bigint from public.expenses where term_id=t.id and status='Published')
 from public.academic_terms t join public.term_funds f on f.term_id=t.id where t.is_current));
select pg_temp.assert_equals('current portrait rows',4,(select count(*) from public.officers where term_id='TERM-2026-2027-FIRST' and portrait_path ~ '^/images/officers/officer-[1-4]\.webp$'));
set local role anon;
select pg_temp.expect_count('published ledger',2,'select count(*) from public.term_funds');
select pg_temp.expect_count('published attendance aggregates',4,$$select count(*) from public.public_officer_attendance('TERM-2026-2027-FIRST')$$);
select pg_temp.expect_count('archived attendance hidden',0,$$select count(*) from public.public_officer_attendance('TERM-2025-2026-MIDYEAR')$$);
select pg_temp.expect_count('archived funds hidden',0,$$select count(*) from public.term_funds where term_id='TERM-2025-2026-MIDYEAR'$$);
reset role;

rollback;
