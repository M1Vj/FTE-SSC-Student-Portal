-- Check the Held attendance policy against the locked meeting before writing.
create or replace function public.admin_set_meeting_attendance(
  p_meeting_id text,
  p_officer_id text,
  p_term_id text,
  p_status text
)
returns setof public.meeting_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := p_status;
  v_meeting_date date;
begin
  if v_status = 'Absent' then
    v_status := 'Unexcused';
  end if;
  if p_meeting_id is null or p_officer_id is null or p_term_id is null
     or v_status is null
     or not (v_status in ('Present', 'Late', 'Excused', 'Unexcused')) then
    raise exception 'Meeting attendance is invalid.' using errcode = '22023';
  end if;

  select meeting_date into v_meeting_date
    from public.meetings
    where id = p_meeting_id and term_id = p_term_id
    for update;
  if not found then
    raise exception 'Meeting was not found.';
  end if;

  perform 1
    from public.officers
    where id = p_officer_id and term_id = p_term_id and active
    for update;
  if not found then
    raise exception 'Officer was not found.';
  end if;

  -- A date edit may have committed since the caller read the meeting, or
  -- the Manila day may have rolled over while waiting for the locks.
  -- Held first entries and corrections use the version-checked RPC instead.
  if v_meeting_date < (clock_timestamp() at time zone 'Asia/Manila')::date then
    raise exception 'This meeting is now Held. Reload and review before saving.'
      using errcode = 'PT409';
  end if;

  update public.meetings
    set updated_at = clock_timestamp()
    where id = p_meeting_id and term_id = p_term_id;

  return query
    insert into public.meeting_attendance as attendance (meeting_id, term_id, officer_id, status)
    values (p_meeting_id, p_term_id, p_officer_id, v_status)
    on conflict (meeting_id, officer_id) do update set
      status = excluded.status,
      recorded_at = clock_timestamp()
    returning attendance.*;
end;
$$;

revoke all on function public.admin_set_meeting_attendance(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_meeting_attendance(text, text, text, text)
  to service_role;
