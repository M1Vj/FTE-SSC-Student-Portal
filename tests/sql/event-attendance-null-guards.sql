BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION pg_temp.ok(v boolean, label text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
END $$;

CREATE FUNCTION pg_temp.state_is(q text, wanted text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE got text;
BEGIN
  BEGIN
    EXECUTE q;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS got = RETURNED_SQLSTATE;
  END;
  IF got IS DISTINCT FROM wanted THEN
    RAISE EXCEPTION 'Expected SQLSTATE %, got % for %', wanted, got, q;
  END IF;
END $$;

-- Synthetic fixtures: distinct event codes and two independently open sessions.
SET LOCAL ROLE service_role;
INSERT INTO public.event_attendance_events(id,code,data)
SELECT ('10000000-0000-0000-0000-00000000000'||i)::uuid,
       repeat(CASE i WHEN 1 THEN 'A' ELSE 'B' END,32),
       jsonb_build_object(
         'title','Synthetic SQL event','status','open','fields',jsonb_build_array('name'),
         'roster','[]'::jsonb,'pinSecret','synthetic-not-a-real-secret',
         'registrationOpensAt',clock_timestamp()-interval '1 hour',
         'registrationClosesAt',clock_timestamp()+interval '1 hour',
         'sessions',jsonb_build_array(
           jsonb_build_object('id','20000000-0000-0000-0000-000000000001',
             'opensAt',clock_timestamp()-interval '1 hour',
             'closesAt',clock_timestamp()+interval '1 hour'),
           jsonb_build_object('id','20000000-0000-0000-0000-000000000002',
             'opensAt',clock_timestamp()-interval '1 hour',
             'closesAt',clock_timestamp()+interval '1 hour')))
FROM generate_series(1,2) AS g(i);

UPDATE public.event_attendance_events SET data=data || jsonb_build_object('privacyNotice',jsonb_build_object('version','synthetic-v1','basis','consent'));
DO $$
DECLARE a jsonb; b jsonb; denied jsonb;
        candidate jsonb := jsonb_build_object(
          'id','30000000-0000-0000-0000-000000000001',
          'student',jsonb_build_object('studentId','000123','name','Synthetic One'),
          'recoveryHash',repeat('b',64),'passHash',repeat('a',64),'noticeEvidence',jsonb_build_object('notice',jsonb_build_object('version','synthetic-v1','basis','consent'),'action','consent','noticeVersion','synthetic-v1'));
BEGIN
  a := public.register_event_pass(repeat('A',32),1,candidate);
  PERFORM pg_temp.ok(NOT (a ? 'error'),'first registration succeeds');
  b := public.register_event_pass(repeat('A',32),1,candidate);
  PERFORM pg_temp.ok(a=b,'same proof retry returns original receipt');
  denied := public.register_event_pass(repeat('A',32),1,
    candidate || jsonb_build_object('recoveryHash',repeat('c',64)));
  PERFORM pg_temp.ok(denied=jsonb_build_object('error',
    'Already registered; ask an officer at the desk.'),'other proof reveals no receipt');
  PERFORM pg_temp.ok((SELECT count(*)=1 FROM public.event_attendance_registrations),
    'one event/student registration');
  PERFORM pg_temp.ok((SELECT student_id='000123' FROM public.event_attendance_registrations),
    'student ID remains text with leading zeroes');
  PERFORM pg_temp.ok((SELECT count(*)=0 FROM public.event_attendance_records),
    'registration never records attendance');
END $$;

-- Populate all private tables before RLS probes (scans create records/attempts).
DO $$
DECLARE first_result jsonb; replay jsonb; duplicate_result jsonb; bad jsonb;
        a1 uuid := '40000000-0000-0000-0000-000000000001';
        sid uuid := '20000000-0000-0000-0000-000000000001';
BEGIN
  first_result := public.scan_event_pass(repeat('A',32),sid,a1,'sql-officer',repeat('a',64),NULL,NULL);
  PERFORM pg_temp.ok(first_result->>'duplicate'='false' AND NOT(first_result ? 'error'),
    'first scan records');
  replay := public.scan_event_pass(repeat('A',32),sid,a1,'sql-officer',repeat('a',64),NULL,NULL);
  PERFORM pg_temp.ok(replay=first_result,'lost response retry returns exact durable result');
  duplicate_result := public.scan_event_pass(repeat('A',32),sid,
    '40000000-0000-0000-0000-000000000002','second-officer',repeat('a',64),NULL,NULL);
  PERFORM pg_temp.ok(duplicate_result->>'duplicate'='true' AND
    duplicate_result->'record'=first_result->'record','new attempt preserves original record/time/actor');
  bad := public.scan_event_pass(repeat('A',32),sid,a1,'different-officer',repeat('a',64),NULL,NULL);
  PERFORM pg_temp.ok(bad->>'error'='Attempt identifier was already used.','actor cannot rebind attempt');
  bad := public.scan_event_pass(repeat('A',32),'20000000-0000-0000-0000-000000000002',
    a1,'sql-officer',repeat('a',64),NULL,NULL);
  PERFORM pg_temp.ok(bad->>'error'='Attempt identifier was already used.','session cannot rebind attempt');
  PERFORM pg_temp.ok((SELECT count(*)=1 FROM public.event_attendance_records),'one canonical row');
  PERFORM pg_temp.ok((SELECT count(*)=2 FROM public.event_attendance_attempts),'two distinct receipts');
  PERFORM pg_temp.ok(public.count_event_attendance(repeat('A',32))->'counts'->>sid::text='1',
    'headcount counts records, not attempts');
END $$;
INSERT INTO public.event_attendance_audit(event_id,actor,action,reason,snapshot)
VALUES ('10000000-0000-0000-0000-000000000001','sql-officer','fixture','Synthetic probe','{}');
RESET ROLE;

DO $$
DECLARE original public.event_attendance_events; reg public.event_attendance_registrations; audits bigint;
        candidate jsonb; denied jsonb; accepted jsonb;
BEGIN
 SELECT * INTO original FROM public.event_attendance_events WHERE code=repeat('A',32);
 SELECT * INTO reg FROM public.event_attendance_registrations WHERE event_id=original.id;
 SELECT count(*) INTO audits FROM public.event_attendance_audit;
 PERFORM pg_temp.state_is($q$SELECT public.save_event_attendance('10000000-0000-0000-0000-000000000001',NULL,(SELECT data || '{"title":"Unversioned overwrite"}'::jsonb FROM public.event_attendance_events WHERE code=repeat('A',32)),'sql-officer')$q$,'P0001');
 PERFORM pg_temp.ok((SELECT to_jsonb(e)=to_jsonb(original) FROM public.event_attendance_events e WHERE id=original.id),'NULL save leaves event unchanged');
 candidate := jsonb_build_object('id','30000000-0000-0000-0000-000000000009',
   'student',jsonb_build_object('studentId','NULL-REV','name','Synthetic Nine'),
   'passHash',repeat('e',64),'recoveryHash',repeat('f',64),
   'noticeEvidence',jsonb_build_object('notice',original.data->'privacyNotice',
     'noticeVersion',original.data->'privacyNotice'->>'version','action','consent'));
 denied := public.register_event_pass(repeat('A',32),NULL,candidate);
 PERFORM pg_temp.ok(denied=jsonb_build_object('error','Event changed. Reload and try again.'),
   'NULL registration revision returns the exact concurrency error');
 PERFORM pg_temp.ok(NOT EXISTS(SELECT 1 FROM public.event_attendance_registrations WHERE student_id='NULL-REV'),'NULL revision does not register');
 PERFORM pg_temp.ok(public.reissue_event_pass(original.id,reg.id,1,repeat('e',64),'sql-officer',NULL) ? 'error','NULL reason rejected');
 PERFORM pg_temp.ok((SELECT to_jsonb(r)=to_jsonb(reg) FROM public.event_attendance_registrations r WHERE id=reg.id),'NULL reason leaves pass unchanged');
 PERFORM pg_temp.ok((SELECT count(*)=audits FROM public.event_attendance_audit),'no rejected-call audit mutation');
 accepted := public.register_event_pass(repeat('A',32),original.revision,candidate);
 PERFORM pg_temp.ok(NOT (accepted ? 'error'),'same candidate succeeds at the current revision');
 PERFORM pg_temp.ok((SELECT count(*)=1 FROM public.event_attendance_registrations WHERE student_id='NULL-REV'),
   'positive control creates exactly one registration');
END $$;
RESET ROLE;
ROLLBACK;
