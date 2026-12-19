-- Attendance audit fix (FSEC-03). Apply through the owner's later migration gate.
-- Event creation writes exactly one actor-attributed audit row in the same transaction.
create function public.create_event_attendance(p_id uuid, p_code text, p_data jsonb, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result public.event_attendance_events;
begin
  if nullif(trim(p_actor), '') is null then raise exception 'Administrator access is required.'; end if;
  insert into public.event_attendance_events(id, code, revision, data)
    values (p_id, p_code, 1, p_data) returning * into result;
  insert into public.event_attendance_audit(event_id, actor, action, snapshot)
    values (result.id, p_actor, 'create', jsonb_build_object('after', result.data - 'pinSecret'));
  return to_jsonb(result);
end $$;
revoke all on function public.create_event_attendance(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_event_attendance(uuid, text, jsonb, text) to service_role;
