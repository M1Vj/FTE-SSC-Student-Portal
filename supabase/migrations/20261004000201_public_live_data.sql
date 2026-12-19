-- Public live evidence: ledger, site-relative portraits and aggregate-only attendance.
begin;
create table if not exists public.term_funds (
  term_id text primary key references public.academic_terms(id) on delete cascade,
  inflow_cents bigint not null default 0 check (inflow_cents >= 0),
  committed_cents bigint not null default 0 check (committed_cents >= 0),
  updated_at timestamptz not null default now()
);
alter table public.term_funds enable row level security;
drop policy if exists public_read_published_term_funds on public.term_funds;
create policy public_read_published_term_funds on public.term_funds for select to anon, authenticated
using (exists (select 1 from public.academic_terms t where t.id = term_funds.term_id and t.publication_status = 'published'));
revoke all on table public.term_funds from public, anon, authenticated, service_role;
grant select on table public.term_funds to anon, authenticated;
grant select, insert, update, delete on table public.term_funds to service_role;
drop trigger if exists term_funds_touch_updated_at on public.term_funds;
create trigger term_funds_touch_updated_at before update on public.term_funds
for each row execute function public.touch_updated_at();

alter table public.officers add column if not exists portrait_path text;
alter table public.officers drop constraint if exists officers_portrait_path_check;
alter table public.officers add constraint officers_portrait_path_check
check (portrait_path is null or portrait_path ~ '^/images/([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+$');

-- Dates and individual attendance stay private, including meetings formerly readable.
revoke all on table public.meetings, public.meeting_attendance from public, anon, authenticated;
drop policy if exists public_read_published_meetings on public.meetings;

-- academic_terms.id is text (including TERM-* demo IDs); the RPC matches that FK.
-- Held matches meetingStatus in src/server/admin/store.ts: before today in Manila.
drop function if exists public.public_officer_attendance(text);
create function public.public_officer_attendance(p_term_key text)
returns table (officer_id text, held_count bigint, attended_count bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, count(m.id), count(a.meeting_id) filter (where a.status in ('Present','Late'))
  from public.academic_terms t
  join public.officers o on o.term_id = t.id and o.council_id = t.council_id and o.active
  left join public.meetings m on m.term_id = t.id and m.council_id = t.council_id
    and m.meeting_date < (pg_catalog.now() at time zone 'Asia/Manila')::date
  left join public.meeting_attendance a on a.term_id = t.id and a.officer_id = o.id and a.meeting_id = m.id
  where t.id = p_term_key and t.publication_status = 'published'
  group by o.id;
$$;
revoke all on function public.public_officer_attendance(text) from public, anon, authenticated, service_role;
grant execute on function public.public_officer_attendance(text) to anon, authenticated, service_role;
-- UUID callers use the requested API signature; legacy text IDs use p_term_key.
-- Distinct argument names let PostgREST select the overload without ambiguity.
create or replace function public.public_officer_attendance(p_term_id uuid)
returns table (officer_id text, held_count bigint, attended_count bigint)
language sql stable security definer set search_path = '' as $$
  select * from public.public_officer_attendance(p_term_key => p_term_id::text);
$$;
revoke all on function public.public_officer_attendance(uuid) from public, anon, authenticated, service_role;
grant execute on function public.public_officer_attendance(uuid) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
