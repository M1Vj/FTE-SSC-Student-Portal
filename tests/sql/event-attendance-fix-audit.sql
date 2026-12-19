BEGIN;
SET LOCAL ROLE service_role;
-- FLOW-05: attachment retention runs from the decision that stands.
DO $$
DECLARE eid uuid := gen_random_uuid(); pending uuid := gen_random_uuid(); appealed uuid := gen_random_uuid();
  recent uuid := gen_random_uuid(); old uuid := gen_random_uuid(); result jsonb;
  file jsonb; base jsonb;
BEGIN
  INSERT INTO public.event_attendance_events(id,code,data)
    VALUES(eid,repeat('F',32),jsonb_build_object('title','Synthetic fix audit','status','closed','sessions','[]'::jsonb,'attachmentRetentionDays',30));
  base := jsonb_build_object('createdAt','2020-01-01T00:00:00Z','revision',1,'noticeEvidence',jsonb_build_object('attachmentRetentionDays',30));
  file := jsonb_build_object('key','k','contentType','application/pdf','size',10);
  INSERT INTO public.event_attendance_excuses(id,event_id,reference,student_id,data) VALUES
    (pending,eid,'FTEEX1:'||repeat('a',43),'S-1',base||jsonb_build_object('id',pending,'status','Submitted','attachment',file)),
    (appealed,eid,'FTEEX1:'||repeat('b',43),'S-2',base||jsonb_build_object('id',appealed,'status','Appealed','attachment',file,
      'decision',jsonb_build_object('at','2020-01-02T00:00:00Z','approved',false))),
    (recent,eid,'FTEEX1:'||repeat('c',43),'S-3',base||jsonb_build_object('id',recent,'status','Approved','attachment',file,
      'decision',jsonb_build_object('at',clock_timestamp()-interval '29 days','approved',true))),
    (old,eid,'FTEEX1:'||repeat('d',43),'S-4',base||jsonb_build_object('id',old,'status','Appeal rejected','attachment',file,
      'decision',jsonb_build_object('at',clock_timestamp()-interval '400 days','approved',false),
      'appealDecision',jsonb_build_object('at',clock_timestamp()-interval '31 days','approved',false)));
  result := public.mutate_event_excuse(repeat('F',32),'purge-attachment',jsonb_build_object('id',pending),'admin:synthetic');
  IF NOT (result ? 'error') THEN RAISE EXCEPTION 'Undecided excuse purged'; END IF;
  result := public.mutate_event_excuse(repeat('F',32),'purge-attachment',jsonb_build_object('id',appealed),'admin:synthetic');
  IF NOT (result ? 'error') THEN RAISE EXCEPTION 'Appealed excuse purged'; END IF;
  result := public.mutate_event_excuse(repeat('F',32),'purge-attachment',jsonb_build_object('id',recent),'admin:synthetic');
  IF NOT (result ? 'error') THEN RAISE EXCEPTION 'Recent decision purged before retention'; END IF;
  result := public.mutate_event_excuse(repeat('F',32),'purge-attachment',jsonb_build_object('id',old),'admin:synthetic');
  IF result <> '{"ok":true}'::jsonb OR EXISTS(SELECT 1 FROM public.event_attendance_excuses WHERE id=old AND data ? 'attachment')
    THEN RAISE EXCEPTION 'Expired final decision not purged: %', result; END IF;
  IF (SELECT count(*) FROM public.event_attendance_excuses WHERE event_id=eid AND data ? 'attachment')<>3
    THEN RAISE EXCEPTION 'Unexpired attachments changed'; END IF;
END $$;
-- FLOW-02: the public status projection carries reason, time and final flag, never the actor.
DO $$
DECLARE eid uuid := gen_random_uuid(); xid uuid := gen_random_uuid(); result jsonb;
BEGIN
  INSERT INTO public.event_attendance_events(id,code,data)
    VALUES(eid,repeat('G',32),jsonb_build_object('title','Synthetic projection','status','closed','sessions','[]'::jsonb));
  INSERT INTO public.event_attendance_excuses(id,event_id,reference,student_id,data) VALUES
    (xid,eid,'FTEEX1:'||repeat('e',43),'S-9',jsonb_build_object('id',xid,'status','Appeal rejected','revision',4,'sessionIds','[]'::jsonb,
      'reference','FTEEX1:'||repeat('e',43),'reason','Synthetic private reason',
      'decision',jsonb_build_object('actor','officer:secret','reason','No date shown.','approved',false,'at','2026-10-25T01:10:00Z'),
      'appeal',jsonb_build_object('statement','Synthetic appeal','at','2026-10-25T02:00:00Z'),
      'appealDecision',jsonb_build_object('actor','officer:other','reason','Still no date.','approved',false,'at','2026-10-26T02:00:00Z')));
  result := public.mutate_event_excuse(repeat('G',32),'status',jsonb_build_object('reference','FTEEX1:'||repeat('e',43),'studentId','S-9'),NULL);
  IF result->'decisions' IS DISTINCT FROM jsonb_build_array(
      jsonb_build_object('reason','No date shown.','at','2026-10-25T01:10:00Z','final',false),
      jsonb_build_object('reason','Still no date.','at','2026-10-26T02:00:00Z','final',true))
    THEN RAISE EXCEPTION 'Unexpected decision projection: %', result; END IF;
  IF result::text LIKE '%officer:%' OR result::text LIKE '%Synthetic private reason%' OR result::text LIKE '%Synthetic appeal%'
    THEN RAISE EXCEPTION 'Projection leaked private fields: %', result; END IF;
END $$;
-- FSEC-03: creation inserts the event and exactly one actor-attributed create audit.
DO $$
DECLARE eid uuid := gen_random_uuid(); result jsonb;
BEGIN
  result := public.create_event_attendance(eid,repeat('H',32),jsonb_build_object('title','Synthetic create','status','draft',
    'sessions','[]'::jsonb,'roster','[]'::jsonb,'pinSecret',repeat('s',64)),'officer:creator');
  IF (result->>'id')::uuid IS DISTINCT FROM eid OR (result->>'revision')::integer<>1 THEN RAISE EXCEPTION 'Create returned %', result; END IF;
  IF (SELECT count(*) FROM public.event_attendance_audit WHERE event_id=eid)<>1
    OR NOT EXISTS(SELECT 1 FROM public.event_attendance_audit WHERE event_id=eid AND action='create' AND actor='officer:creator'
      AND snapshot->'after'->>'title'='Synthetic create' AND NOT (snapshot->'after' ? 'pinSecret'))
    THEN RAISE EXCEPTION 'Create audit missing or carries the PIN secret'; END IF;
  BEGIN
    PERFORM public.create_event_attendance(gen_random_uuid(),repeat('J',32),jsonb_build_object('title','x','status','draft'),' ');
    RAISE EXCEPTION 'Blank actor created an event';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Administrator access is required.' THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM public.event_attendance_events WHERE code=repeat('J',32)) THEN RAISE EXCEPTION 'Blank-actor event persisted'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon','public.create_event_attendance(uuid,text,jsonb,text)','execute')
    OR has_function_privilege('authenticated','public.create_event_attendance(uuid,text,jsonb,text)','execute')
    THEN RAISE EXCEPTION 'Public event creation must be denied'; END IF;
END $$;
ROLLBACK;
