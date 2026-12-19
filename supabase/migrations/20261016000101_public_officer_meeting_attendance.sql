-- Publish only held-meeting labels and attendance for visible officers.
begin;
create function public.public_officer_meeting_attendance(p_term_key text)
returns table (
  officer_id text,
  meeting_id text,
  meeting_date date,
  meeting_type text,
  meeting_title text,
  status text
)
language sql stable security definer set search_path = '' as $$
  select o.id, m.id, m.meeting_date, m.meeting_type, m.title,
    case when a.status in ('Present', 'Late', 'Excused', 'Unexcused') then a.status
      when a.status = 'Absent' then 'Unexcused'
      else null end
  from public.academic_terms t
  join public.officers o on o.term_id = t.id and o.council_id = t.council_id and o.active
  join public.meetings m on m.term_id = t.id and m.council_id = t.council_id
    and m.meeting_date < (pg_catalog.now() at time zone 'Asia/Manila')::date
  left join public.meeting_attendance a on a.term_id = t.id and a.officer_id = o.id and a.meeting_id = m.id
  where t.id = p_term_key and t.publication_status = 'published'
  order by m.meeting_date desc, m.id asc, o.id asc;
$$;
revoke all on function public.public_officer_meeting_attendance(text) from public, anon, authenticated, service_role;
grant execute on function public.public_officer_meeting_attendance(text) to anon, authenticated, service_role;

create function public.public_officer_meeting_attendance(p_term_id uuid)
returns table (
  officer_id text,
  meeting_id text,
  meeting_date date,
  meeting_type text,
  meeting_title text,
  status text
)
language sql stable security definer set search_path = '' as $$
  select * from public.public_officer_meeting_attendance(p_term_key => p_term_id::text);
$$;
revoke all on function public.public_officer_meeting_attendance(uuid) from public, anon, authenticated, service_role;
grant execute on function public.public_officer_meeting_attendance(uuid) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
