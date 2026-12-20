-- SECFIX fix round 2: disposable-PostgreSQL rehearsal assertions.
-- Run: bash tmp/admin-loop/pg-rehearse.sh tests/sql/admin-rpc-rehearsal.sql
-- Every block raises on failure, so any defect fails the gate.
-- Covers: project RPC (happy/stale/NULL/non-object), meeting correction
-- upsert without deleting omitted rows, canonical attendance allowlist,
-- meeting version bump on attendance writes, officer locking, email save
-- and key-removal preservation, audit-and-change atomicity via a hostile
-- audit trigger, service_role-only EXECUTE, and atomic project deletion.

-- 0. Seed: council, published term, officers, one meeting, one project.
insert into public.councils (id, name) values ('fte-ssc', 'Rehearse Council')
  on conflict (id) do nothing;

insert into public.academic_terms
  (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status)
values
  ('rehearse-term', 'fte-ssc', 'rehearse', '2026-2027', 'First Semester',
   '2026-08-01', '2027-01-31', 'published')
  on conflict (id) do update set publication_status = 'published';

insert into public.officers (id, council_id, term_id, name, position, committee)
values
  ('rehearse-off-1', 'fte-ssc', 'rehearse-term', 'Rehearse One', 'Chair', 'Executive'),
  ('rehearse-off-2', 'fte-ssc', 'rehearse-term', 'Rehearse Two', 'Member', 'Executive')
  on conflict (term_id, id) do nothing;

insert into public.meetings
  (id, council_id, term_id, meeting_date, title, time_label, location, meeting_type, agenda)
values
  ('rehearse-meet-1', 'fte-ssc', 'rehearse-term', (clock_timestamp() at time zone 'Asia/Manila')::date + 1,
   'Rehearse Meeting', '10:00 AM', 'Room 1', 'Regular', '[]')
  on conflict (id) do nothing;

insert into public.projects
  (id, council_id, term_id, slug, name, status, published, summary, details)
values
  ('rehearse-proj-1', 'fte-ssc', 'rehearse-term', 'rehearse-proj-1',
   'Rehearse Project', 'Proposed', false, 'seed', '{}')
  on conflict (id) do nothing;

-- 1. Project RPC happy path: correct version updates and bumps updated_at.
do $$
declare
  stamp timestamptz;
  bumped timestamptz;
begin
  select updated_at into stamp from public.projects where id = 'rehearse-proj-1';
  perform public.admin_update_project(
    'rehearse-proj-1', 'rehearse-term',
    '{"name": "Rehearse Project v2"}'::jsonb, stamp);
  if not found then
    raise exception 'project RPC happy path returned no row';
  end if;
  select updated_at into bumped from public.projects where id = 'rehearse-proj-1';
  if (select name from public.projects where id = 'rehearse-proj-1') <> 'Rehearse Project v2' then
    raise exception 'project RPC happy path did not persist the name';
  end if;
  if bumped is not distinct from stamp then
    raise exception 'project RPC happy path did not advance updated_at';
  end if;
end $$;

-- 2. Stale version conflicts (zero rows), NULL version rejected.
do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.projects where id = 'rehearse-proj-1';
  perform public.admin_update_project(
    'rehearse-proj-1', 'rehearse-term',
    '{"name": "stale overwrite"}'::jsonb, stamp - interval '1 second');
  if found then
    raise exception 'project RPC accepted a stale version';
  end if;
  if (select name from public.projects where id = 'rehearse-proj-1') = 'stale overwrite' then
    raise exception 'stale project write changed the row';
  end if;
  perform public.admin_update_project(
    'rehearse-proj-1', 'rehearse-term',
    '{"name": "null version overwrite"}'::jsonb, null);
  if found then
    raise exception 'project RPC accepted a NULL version';
  end if;
  if (select name from public.projects where id = 'rehearse-proj-1') = 'null version overwrite' then
    raise exception 'NULL-version project write changed the row';
  end if;
  -- Fix round 1 item 2.2: the 3-argument bypass overload is gone (the 4th
  -- argument has no default, so every caller must supply the version).
  if to_regprocedure('public.admin_update_project(text,text,jsonb)') is not null then
    raise exception 'project RPC still exposes a version-less overload';
  end if;
end $$;

-- 3. Non-object patch and non-object details raise the restored errors.
do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.projects where id = 'rehearse-proj-1';
  begin
    perform public.admin_update_project(
      'rehearse-proj-1', 'rehearse-term', '["not","an","object"]'::jsonb, stamp);
    raise exception 'project RPC accepted a non-object patch';
  exception when sqlstate '22023' then
    null;
  end;
  begin
    perform public.admin_update_project(
      'rehearse-proj-1', 'rehearse-term', '{"details": ["nope"]}'::jsonb, stamp);
    raise exception 'project RPC accepted non-object details';
  exception when sqlstate '22023' then
    null;
  end;
end $$;

-- 4. Meeting correction upserts supplied rows and never deletes omitted rows.
insert into public.meeting_attendance (meeting_id, term_id, officer_id, status)
values
  ('rehearse-meet-1', 'rehearse-term', 'rehearse-off-1', 'Present'),
  ('rehearse-meet-1', 'rehearse-term', 'rehearse-off-2', 'Late')
  on conflict (meeting_id, officer_id) do update set status = excluded.status;

do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.meetings where id = 'rehearse-meet-1';
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb,
    '[{"officer_id": "rehearse-off-1", "status": "Excused"}]'::jsonb,
    stamp, 'rehearse', 'req-upsert', 'rehearsal keeps the omitted row');
  if not found then
    raise exception 'meeting correction upsert returned no row';
  end if;
  if (select status from public.meeting_attendance
      where meeting_id = 'rehearse-meet-1' and officer_id = 'rehearse-off-1') <> 'Excused' then
    raise exception 'meeting correction did not upsert the supplied row';
  end if;
  if (select status from public.meeting_attendance
      where meeting_id = 'rehearse-meet-1' and officer_id = 'rehearse-off-2') <> 'Late' then
    raise exception 'meeting correction deleted an omitted row';
  end if;
end $$;

-- 5. Canonical allowlist: Unexcused accepted, bogus status raises, NULL
-- version and stale version return zero rows.
do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.meetings where id = 'rehearse-meet-1';
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb,
    '[{"officer_id": "rehearse-off-2", "status": "Unexcused"}]'::jsonb,
    stamp, 'rehearse', 'req-allowlist', 'rehearsal allowlist probe');
  if not found then
    raise exception 'meeting correction rejected valid Unexcused status';
  end if;
  select updated_at into stamp from public.meetings where id = 'rehearse-meet-1';
  begin
    perform public.admin_correct_meeting(
      'rehearse-meet-1', 'rehearse-term', '{}'::jsonb,
      '[{"officer_id": "rehearse-off-2", "status": "Sleeping"}]'::jsonb,
      stamp, 'rehearse', 'req-bad', 'rehearsal bad status probe');
    raise exception 'meeting correction accepted an invalid status';
  exception when sqlstate '22023' then
    null;
  end;
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb, '[]'::jsonb,
    null, 'rehearse', 'req-nullver', 'rehearsal null version probe');
  if found then
    raise exception 'meeting correction accepted a NULL version';
  end if;
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb, '[]'::jsonb,
    stamp - interval '1 second', 'rehearse', 'req-stale', 'rehearsal stale probe');
  if found then
    raise exception 'meeting correction accepted a stale version';
  end if;
end $$;

-- 6. Attendance writes bump the parent meeting version: the pre-write stamp
-- goes stale immediately after an attendance-only correction.
do $$
declare
  before_stamp timestamptz;
begin
  select updated_at into before_stamp from public.meetings where id = 'rehearse-meet-1';
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb,
    '[{"officer_id": "rehearse-off-1", "status": "Present"}]'::jsonb,
    before_stamp, 'rehearse', 'req-bump', 'rehearsal bump probe');
  if not found then
    raise exception 'attendance-only correction returned no row';
  end if;
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb, '[]'::jsonb,
    before_stamp, 'rehearse', 'req-bump-stale', 'rehearsal bump stale probe');
  if found then
    raise exception 'attendance write did not advance the meeting version';
  end if;
end $$;

-- 7. Legacy Absent normalizes to Unexcused in both attendance writers.
do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.meetings where id = 'rehearse-meet-1';
  perform public.admin_correct_meeting(
    'rehearse-meet-1', 'rehearse-term', '{}'::jsonb,
    '[{"officer_id": "rehearse-off-1", "status": "Absent"}]'::jsonb,
    stamp, 'rehearse', 'req-absent', 'rehearsal legacy status probe');
  if not found then
    raise exception 'meeting correction rejected legacy Absent status';
  end if;
  if (select status from public.meeting_attendance
      where meeting_id = 'rehearse-meet-1' and officer_id = 'rehearse-off-1') <> 'Unexcused' then
    raise exception 'legacy Absent was not normalized to Unexcused';
  end if;
  perform public.admin_set_meeting_attendance(
    'rehearse-meet-1', 'rehearse-off-2', 'rehearse-term', 'Absent');
  if not found then
    raise exception 'set-attendance rejected legacy Absent status';
  end if;
  if (select status from public.meeting_attendance
      where meeting_id = 'rehearse-meet-1' and officer_id = 'rehearse-off-2') <> 'Unexcused' then
    raise exception 'set-attendance did not normalize Absent to Unexcused';
  end if;
end $$;

-- 8. Email save happy path, then key removal preserves configuration.
do $$
begin
  perform public.admin_save_email_settings(
    '{"email_from": "board@rehearse.invalid", "email_notify_to": ["a@rehearse.invalid"]}'::jsonb,
    '{"ciphertext": "c", "iv": "i", "tag": "t"}'::jsonb,
    false, 'rehearse', 'email.save', 'req-email-save', 'rehearsal email save');
  if not found then
    raise exception 'email save returned no row';
  end if;
  if (select email_from from public.admin_settings where council_id = 'fte-ssc')
     <> 'board@rehearse.invalid' then
    raise exception 'email save did not persist email_from';
  end if;
  if not exists (select 1 from public.admin_secrets where name = 'resend') then
    raise exception 'email save did not store the secret';
  end if;
  perform public.admin_save_email_settings(
    '{}'::jsonb, null, true,
    'rehearse', 'email.key_remove', 'req-key-remove', 'rehearsal key removal');
  if not found then
    raise exception 'key removal returned no row';
  end if;
  if exists (select 1 from public.admin_secrets where name = 'resend') then
    raise exception 'key removal did not delete the secret';
  end if;
  if (select email_from from public.admin_settings where council_id = 'fte-ssc')
     <> 'board@rehearse.invalid' then
    raise exception 'key removal overwrote the preserved configuration';
  end if;
  if (select email_from from public.admin_settings where council_id = 'fte-ssc') is null then
    raise exception 'email_from violated NOT NULL after key removal';
  end if;
end $$;

-- 9. Audit-and-change atomicity: a hostile audit trigger aborts the whole
-- account write, leaving no row behind.
create or replace function public.rehearse_always_raise()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'rehearsal audit outage' using errcode = 'P0001';
end $$;

do $$
begin
  if exists (select 1 from public.admin_accounts where email = 'atomic@rehearse.invalid') then
    raise exception 'atomicity probe account already exists';
  end if;
  create trigger rehearse_audit_outage
    before insert on public.admin_audit_log
    for each row execute function public.rehearse_always_raise();
  begin
    perform public.admin_save_officer_account(
      '{"id": "11111111-1111-4111-8111-111111111111", "email": "atomic@rehearse.invalid", "sections": ["dashboard"], "active": true}'::jsonb,
      null, 'rehearse', 'account.invite', 'req-atomic', 'rehearsal atomicity',
      'null'::jsonb, '{}'::jsonb);
    raise exception 'account write survived a failing audit';
  exception when sqlstate 'P0001' then
    null;
  end;
  if exists (select 1 from public.admin_accounts where email = 'atomic@rehearse.invalid') then
    raise exception 'failed audit left the account row behind';
  end if;
end $$;

drop trigger if exists rehearse_audit_outage on public.admin_audit_log;
drop function if exists public.rehearse_always_raise();

-- 10. Account version CAS: insert, conflicting stale update, happy update.
do $$
declare
  ver integer;
begin
  perform public.admin_save_officer_account(
    '{"id": "22222222-2222-4222-8222-222222222222", "email": "cas@rehearse.invalid", "sections": ["dashboard"], "active": true}'::jsonb,
    null, 'rehearse', 'account.invite', 'req-cas-invite', 'rehearsal cas invite',
    'null'::jsonb, '{}'::jsonb);
  if not found then
    raise exception 'account invite returned no row';
  end if;
  select version into ver from public.admin_accounts
    where email = 'cas@rehearse.invalid';
  perform public.admin_save_officer_account(
    ('{"id": "22222222-2222-4222-8222-222222222222", "email": "cas@rehearse.invalid", "sections": ["dashboard"], "active": false}'::jsonb),
    ver + 99, 'rehearse', 'account.access', 'req-cas-stale', 'rehearsal stale access',
    '{}'::jsonb, '{}'::jsonb);
  if found then
    raise exception 'account write accepted a stale version';
  end if;
  if not (select active from public.admin_accounts where email = 'cas@rehearse.invalid') then
    raise exception 'stale account write changed the row';
  end if;
  perform public.admin_save_officer_account(
    '{"id": "22222222-2222-4222-8222-222222222222", "email": "cas@rehearse.invalid", "sections": ["dashboard"], "active": false}'::jsonb,
    ver, 'rehearse', 'account.access', 'req-cas-ok', 'rehearsal access off',
    '{}'::jsonb, '{}'::jsonb);
  if not found then
    raise exception 'account access change with the fresh version returned no row';
  end if;
end $$;

-- 11. Atomic project deletion: public rows and linked rows refuse, the
-- private unlinked row deletes with its audit.
insert into public.expenses
  (receipt, council_id, term_id, description, category, amount_cents, status)
values
  ('OR-2026-901', 'fte-ssc', 'rehearse-term', 'linked', 'Supplies', 100, 'Published')
  on conflict (term_id, receipt) do nothing;

insert into public.projects
  (id, council_id, term_id, slug, name, status, published, summary, details)
values
  ('rehearse-proj-public', 'fte-ssc', 'rehearse-term', 'rehearse-proj-public',
   'Public Project', 'Proposed', true, 'pub', '{}'),
  ('rehearse-proj-linked', 'fte-ssc', 'rehearse-term', 'rehearse-proj-linked',
   'Linked Project', 'Proposed', false, 'lnk', '{"linkedReceipt": "OR-2026-901"}')
  on conflict (id) do nothing;

do $$
declare
  stamp timestamptz;
begin
  select updated_at into stamp from public.projects where id = 'rehearse-proj-public';
  perform public.admin_delete_project(
    'rehearse-proj-public', 'rehearse-term', stamp,
    'rehearse', 'req-del-public', 'rehearsal public delete refused');
  if found then
    raise exception 'atomic delete removed a public project';
  end if;
  if not exists (select 1 from public.projects where id = 'rehearse-proj-public') then
    raise exception 'public project row went missing after refused delete';
  end if;
  select updated_at into stamp from public.projects where id = 'rehearse-proj-linked';
  perform public.admin_delete_project(
    'rehearse-proj-linked', 'rehearse-term', stamp,
    'rehearse', 'req-del-linked', 'rehearsal linked delete refused');
  if found then
    raise exception 'atomic delete removed a linked project';
  end if;
  select updated_at into stamp from public.projects where id = 'rehearse-proj-1';
  perform public.admin_delete_project(
    'rehearse-proj-1', 'rehearse-term', stamp - interval '1 second',
    'rehearse', 'req-del-stale', 'rehearsal stale delete');
  if found then
    raise exception 'atomic delete accepted a stale version';
  end if;
  perform public.admin_delete_project(
    'rehearse-proj-1', 'rehearse-term', stamp,
    'rehearse', 'req-del-ok', 'rehearsal delete of the private row');
  if not found then
    raise exception 'atomic delete of the private unlinked row returned no row';
  end if;
  if exists (select 1 from public.projects where id = 'rehearse-proj-1') then
    raise exception 'private project row survived its delete';
  end if;
end $$;

-- 12. service_role-only EXECUTE: anon and authenticated are denied.
do $$
begin
  set role anon;
  begin
    perform public.admin_update_project('x', 'y', '{}'::jsonb, now());
    reset role;
    raise exception 'anon executed admin_update_project';
  exception when sqlstate '42501' then
    null;
  end;
  reset role;
end $$;

do $$
begin
  set role authenticated;
  begin
    perform public.admin_correct_meeting(
      'x', 'y', '{}'::jsonb, '[]'::jsonb, now(), 'a', 'r', 'reason probe');
    reset role;
    raise exception 'authenticated executed admin_correct_meeting';
  exception when sqlstate '42501' then
    null;
  end;
  reset role;
end $$;

do $$
begin
  set role anon;
  begin
    perform public.admin_delete_project('x', 'y', now(), 'a', 'r', 'reason probe');
    reset role;
    raise exception 'anon executed admin_delete_project';
  exception when sqlstate '42501' then
    null;
  end;
  reset role;
end $$;

-- 13. Lane DAL2 items R3/E1: expense and official_record version stamps.
-- The columns backfill on existing rows, the touch triggers bump them on
-- every write, and a stale updated_at predicate matches zero rows.
insert into public.expenses
  (receipt, council_id, term_id, description, category, transacted_on, amount_cents, status)
values
  ('OR-2026-902', 'fte-ssc', 'rehearse-term', 'Rehearse ribbons', 'Supplies', '2026-09-01', 250, 'Approved')
  on conflict (term_id, receipt) do update set description = excluded.description;

insert into public.official_records
  (id, council_id, term_id, title, type, doc_date, status)
values
  ('REC-REHEARSE-1', 'fte-ssc', 'rehearse-term', 'Rehearse Minutes', 'Minutes', '2026-09-01', 'Published')
  on conflict (term_id, id) do update set title = excluded.title, status = 'Published';

do $$
declare
  v_before timestamptz;
  v_after timestamptz;
  v_rows int;
begin
  select updated_at into v_before from public.expenses
    where term_id = 'rehearse-term' and receipt = 'OR-2026-902';
  if v_before is null then raise exception 'expenses.updated_at missing'; end if;
  update public.expenses set description = 'stale write must miss'
    where term_id = 'rehearse-term' and receipt = 'OR-2026-902'
      and updated_at = timestamptz '2000-01-01 00:00:00+00';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'stale expense write matched'; end if;
  if exists (select 1 from public.expenses where term_id = 'rehearse-term'
    and receipt = 'OR-2026-902' and description = 'stale write must miss') then
    raise exception 'stale expense write changed the row';
  end if;
  update public.expenses set description = 'Rehearse ribbons v2'
    where term_id = 'rehearse-term' and receipt = 'OR-2026-902' and updated_at = v_before;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'current expense write missed'; end if;
  select updated_at into v_after from public.expenses
    where term_id = 'rehearse-term' and receipt = 'OR-2026-902';
  if v_after < v_before then raise exception 'expenses.updated_at moved backwards'; end if;

  select updated_at into v_before from public.official_records
    where term_id = 'rehearse-term' and id = 'REC-REHEARSE-1';
  if v_before is null then raise exception 'official_records.updated_at missing'; end if;
  update public.official_records set status = 'Draft'
    where term_id = 'rehearse-term' and id = 'REC-REHEARSE-1'
      and updated_at = timestamptz '2000-01-01 00:00:00+00';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'stale record write matched'; end if;
  update public.official_records set status = 'Draft'
    where term_id = 'rehearse-term' and id = 'REC-REHEARSE-1' and updated_at = v_before;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'current record unpublish missed'; end if;
  if not exists (select 1 from public.official_records where term_id = 'rehearse-term'
    and id = 'REC-REHEARSE-1' and status = 'Draft') then
    raise exception 'record unpublish did not persist';
  end if;
  select updated_at into v_after from public.official_records
    where term_id = 'rehearse-term' and id = 'REC-REHEARSE-1';
  if v_after < v_before then raise exception 'official_records.updated_at moved backwards'; end if;
end $$;
