-- The admin meeting editor currently previews these fields in browser memory.
-- These nullable/defaulted columns preserve existing meeting rows until a
-- validated server-side write path is implemented.
alter table public.meetings
  add column if not exists title text not null default '',
  add column if not exists time_label text not null default '',
  add column if not exists location text not null default '',
  add column if not exists meeting_type text not null default '',
  add column if not exists agenda jsonb not null default '[]'::jsonb,
  add column if not exists minutes_file_path text;

create unique index if not exists meetings_id_term_id_idx
  on public.meetings (id, term_id);

-- Attendance is term-scoped and cannot reference an officer from another term.
create table if not exists public.meeting_attendance (
  meeting_id text not null,
  term_id text not null,
  officer_id text not null,
  status text not null check (status in ('Present', 'Absent', 'Late', 'Excused')),
  recorded_at timestamptz not null default now(),
  primary key (meeting_id, officer_id),
  foreign key (meeting_id, term_id)
    references public.meetings (id, term_id) on delete cascade,
  foreign key (term_id, officer_id)
    references public.officers (term_id, id) on delete cascade
);

create index if not exists meeting_attendance_term_officer_idx
  on public.meeting_attendance (term_id, officer_id);

alter table public.meeting_attendance enable row level security;
revoke all on table public.meeting_attendance
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.meeting_attendance
  to service_role;
