-- One bounded database transaction per HTTP sync batch; no per-item network RPCs.
create function public.sync_event_attendance_attempts(p_code text,p_actor text,p_attempts jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb; result jsonb; message text; acks jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_attempts)<>'array' or jsonb_array_length(p_attempts)>50 or nullif(p_actor,'') is null then
    return jsonb_build_object('error','Sync at most 50 attempts at a time.');
  end if;
  for a in select value from jsonb_array_elements(p_attempts) loop
    result := public.scan_event_pass(p_code,(a->>'sessionId')::uuid,(a->>'attemptId')::uuid,p_actor,a->>'passHash',(a->>'registrationId')::uuid,a);
    if result ? 'error' then
      message := result->>'error';
      acks := acks || jsonb_build_array(jsonb_build_object('attemptId',a->>'attemptId','status',case when message ~ 'window|closed|review' then 'needs review' else 'rejected' end,'message',message));
    else
      acks := acks || jsonb_build_array(jsonb_build_object('attemptId',a->>'attemptId','status',case when (result->>'duplicate')::boolean then 'already recorded' else 'accepted' end));
    end if;
  end loop;
  return jsonb_build_object('acks',acks);
end $$;
revoke all on function public.sync_event_attendance_attempts(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sync_event_attendance_attempts(text,text,jsonb) to service_role;

-- A reasoned reconciliation is durable before the browser removes its evidence.
create unique index event_attendance_reconciliation_once on public.event_attendance_audit(event_id,actor,(snapshot->>'attemptId')) where action='reconcile';
create function public.reconcile_event_attendance_attempt(p_code text,p_actor text,p_attempt jsonb,p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare e public.event_attendance_events;
begin
  if nullif(trim(p_actor),'') is null or coalesce(length(trim(p_reason)),0)<3 then return jsonb_build_object('error','Give a reconciliation reason.'); end if;
  select * into e from public.event_attendance_events where code=p_code;
  if not found or (p_attempt->>'eventId')::uuid is distinct from e.id
    or not exists(select 1 from jsonb_array_elements(e.data->'sessions') s where s->>'id'=p_attempt->>'sessionId')
    or not exists(select 1 from public.event_attendance_registrations r where r.id=(p_attempt->>'registrationId')::uuid and r.event_id=e.id)
    or nullif(p_attempt->>'attemptId','') is null or (p_attempt->>'capturedAt')::timestamptz is null or (p_attempt->>'preparedAt')::timestamptz is null
  then return jsonb_build_object('error','Invalid reconciliation evidence.'); end if;
  insert into public.event_attendance_audit(event_id,actor,action,reason,snapshot)
    values(e.id,p_actor,'reconcile',p_reason,p_attempt) on conflict do nothing;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.reconcile_event_attendance_attempt(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.reconcile_event_attendance_attempt(text,text,jsonb,text) to service_role;
