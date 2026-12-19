BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE eid uuid := gen_random_uuid(); result jsonb;
BEGIN
  INSERT INTO public.event_attendance_events(id,code,data)
    VALUES(eid,repeat('R',32),jsonb_build_object('title','Synthetic R6','sessions','[]'::jsonb));
  PERFORM public.prepare_event_attendance_device(eid,'officer:lost','synthetic-device');
  IF NOT EXISTS(SELECT 1 FROM public.event_attendance_prepared_devices WHERE event_id=eid AND prepared_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Missing preparation timestamp'; END IF;
  result := public.release_event_attendance_device(eid,'officer:lost','synthetic-device','admin:synthetic','x');
  IF NOT (result ? 'error') OR NOT EXISTS(SELECT 1 FROM public.event_attendance_prepared_devices WHERE event_id=eid)
    THEN RAISE EXCEPTION 'Short reason released device'; END IF;
  result := public.release_event_attendance_device(eid,'officer:lost','synthetic-device','admin:synthetic','Lost device; evidence unavailable');
  IF result <> '{"ok":true}'::jsonb OR EXISTS(SELECT 1 FROM public.event_attendance_prepared_devices WHERE event_id=eid)
    THEN RAISE EXCEPTION 'Device release failed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.event_attendance_audit WHERE event_id=eid AND action='device-release'
    AND actor='admin:synthetic' AND snapshot->>'actor'='officer:lost' AND snapshot->>'device_id'='synthetic-device'
    AND snapshot->>'prepared_at' IS NOT NULL)
    THEN RAISE EXCEPTION 'Device release audit missing'; END IF;
  result := public.release_event_attendance_device(eid,'officer:lost','synthetic-device','admin:synthetic','Repeated retirement');
  IF NOT (result ? 'error') THEN RAISE EXCEPTION 'Missing device release should refuse'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon','public.release_event_attendance_device(uuid,text,text,text,text)','execute')
    OR has_function_privilege('authenticated','public.release_event_attendance_device(uuid,text,text,text,text)','execute')
    THEN RAISE EXCEPTION 'Public device release must be denied'; END IF;
END $$;
ROLLBACK;
