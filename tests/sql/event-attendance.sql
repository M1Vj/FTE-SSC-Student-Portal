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
INSERT INTO public.event_attendance_prepared_devices(event_id,actor,device_id)
VALUES ('10000000-0000-0000-0000-000000000001','sql-officer','synthetic-device');
RESET ROLE;

-- Verify RLS flags, effective ACLs, and invoker/search_path declarations.
DO $$
DECLARE t text; role_name text; priv text; f record;
BEGIN
  FOREACH t IN ARRAY ARRAY['events','records','audit','registrations','attempts','registration_limits','prepared_devices'] LOOP
    PERFORM pg_temp.ok((SELECT relrowsecurity FROM pg_class
      WHERE oid=('public.event_attendance_'||t)::regclass),'RLS enabled: '||t);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        PERFORM pg_temp.ok(NOT has_table_privilege(role_name,'public.event_attendance_'||t,priv),
          role_name||' lacks '||priv||' on '||t);
      END LOOP;
    END LOOP;
  END LOOP;
  FOR f IN SELECT p.oid,p.proname,p.prosecdef,p.proconfig FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY(ARRAY[
      'save_event_attendance','record_event_attendance','public_event_attendance','register_event_pass',
      'reissue_event_pass','scan_event_pass','undo_event_pass_scan','count_event_attendance','prepare_event_attendance_device','sync_event_attendance_attempts','reconcile_event_attendance_attempt']) LOOP
    PERFORM pg_temp.ok(NOT f.prosecdef,'invoker: '||f.proname);
    PERFORM pg_temp.ok(EXISTS(SELECT 1 FROM unnest(f.proconfig) c
      WHERE c IN ('search_path=""','search_path=')),'empty search path: '||f.proname);
    PERFORM pg_temp.ok(has_function_privilege('service_role',f.oid,'EXECUTE'),'service execute');
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      PERFORM pg_temp.ok(NOT has_function_privilege(role_name,f.oid,'EXECUTE'),
        role_name||' cannot execute '||f.proname);
    END LOOP;
  END LOOP;
  PERFORM pg_temp.ok((SELECT count(*)=11 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY(ARRAY['save_event_attendance','record_event_attendance',
    'public_event_attendance','register_event_pass','reissue_event_pass','scan_event_pass',
    'undo_event_pass_scan','count_event_attendance','prepare_event_attendance_device','sync_event_attendance_attempts','reconcile_event_attendance_attempt'])),'all eleven exact RPC declarations present');
  PERFORM pg_temp.ok((SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role'),
    'test service role really bypasses RLS');
END $$;

CREATE FUNCTION pg_temp.denied_reads() RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['events','records','audit','registrations','attempts','registration_limits','prepared_devices'] LOOP
    PERFORM pg_temp.state_is('SELECT * FROM public.event_attendance_'||t,'42501');
  END LOOP;
  PERFORM pg_temp.state_is($q$SELECT public.public_event_attendance(repeat('A',32))$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.save_event_attendance(NULL,NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.record_event_attendance(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.register_event_pass(NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.reissue_event_pass(NULL,NULL,NULL,NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.scan_event_pass(NULL,NULL,NULL,NULL,NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.undo_event_pass_scan(NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.count_event_attendance(NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.prepare_event_attendance_device(NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.sync_event_attendance_attempts(NULL,NULL,NULL)$q$,'42501');
  PERFORM pg_temp.state_is($q$SELECT public.reconcile_event_attendance_attempt(NULL,NULL,NULL,NULL)$q$,'42501');
END $$;
SET LOCAL ROLE anon;
SELECT pg_temp.denied_reads();
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.denied_reads();
RESET ROLE;

-- Temporarily defeat ACL protection, so default-deny RLS itself is exercised.
GRANT SELECT,INSERT,UPDATE,DELETE ON public.event_attendance_events,
 public.event_attendance_records, public.event_attendance_audit,
 public.event_attendance_registrations, public.event_attendance_attempts,
 public.event_attendance_registration_limits, public.event_attendance_prepared_devices TO anon,authenticated;
CREATE FUNCTION pg_temp.rls_denies_rows() RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE t text; col text; n bigint;
BEGIN
  FOR t,col IN SELECT * FROM (VALUES ('events','revision'),('records','source'),('audit','action'),
    ('registrations','version'),('attempts','actor'),('registration_limits','attempts'),('prepared_devices','actor')) v(t,c) LOOP
    EXECUTE 'SELECT count(*) FROM public.event_attendance_'||t INTO n;
    PERFORM pg_temp.ok(n=0,'RLS hides seeded '||t);
    EXECUTE format('UPDATE public.event_attendance_%I SET %I=%I',t,col,col);
    GET DIAGNOSTICS n=ROW_COUNT;
    PERFORM pg_temp.ok(n=0,'RLS blocks UPDATE '||t);
    EXECUTE 'DELETE FROM public.event_attendance_'||t;
    GET DIAGNOSTICS n=ROW_COUNT;
    PERFORM pg_temp.ok(n=0,'RLS blocks DELETE '||t);
  END LOOP;
  PERFORM pg_temp.state_is($q$INSERT INTO public.event_attendance_events(id,code,data)
    VALUES ('10000000-0000-0000-0000-000000000099',repeat('Z',32),'{"status":"open"}')$q$,'42501');
END $$;
SET LOCAL ROLE anon;
SELECT pg_temp.rls_denies_rows();
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.rls_denies_rows();
RESET ROLE;

SET LOCAL ROLE service_role;
-- Constraint assertions use valid original rows to isolate uniqueness failures.
SELECT pg_temp.state_is($q$INSERT INTO public.event_attendance_registrations
 (id,event_id,student,recovery_hash,pass_hash)
 SELECT '30000000-0000-0000-0000-000000000002',event_id,student,recovery_hash,repeat('d',64)
 FROM public.event_attendance_registrations LIMIT 1$q$,'23505');
SELECT pg_temp.state_is($q$INSERT INTO public.event_attendance_registrations
 (id,event_id,student,recovery_hash,pass_hash)
 SELECT '30000000-0000-0000-0000-000000000002',
 '10000000-0000-0000-0000-000000000002',student,recovery_hash,pass_hash
 FROM public.event_attendance_registrations LIMIT 1$q$,'23505');
SELECT pg_temp.state_is($q$INSERT INTO public.event_attendance_records
 (event_id,session_id,student,source)
 SELECT event_id,session_id,student,'manual' FROM public.event_attendance_records LIMIT 1$q$,'23505');
SELECT pg_temp.state_is($q$INSERT INTO public.event_attendance_records
 (event_id,session_id,student,source,registration_id)
 SELECT event_id,session_id,'{"studentId":"DIFFERENT"}','scan',registration_id
 FROM public.event_attendance_records LIMIT 1$q$,'23505');
SELECT pg_temp.state_is($q$INSERT INTO public.event_attendance_attempts
 SELECT * FROM public.event_attendance_attempts LIMIT 1$q$,'23505');
-- Separate sessions must remain independently recordable.
SELECT pg_temp.ok(NOT(public.scan_event_pass(repeat('A',32),
 '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003',
 'sql-officer',repeat('a',64),NULL,NULL) ? 'error'),'same pass, second session');
SELECT pg_temp.ok((SELECT count(*)=2 FROM public.event_attendance_records),'two session records');
RESET ROLE;
ROLLBACK;
