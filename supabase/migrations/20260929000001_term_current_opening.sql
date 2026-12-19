-- DAL3a terms: the admin can read, add, and switch the current semester.
-- is_current is the stored pointer (one per council); opening_cents funds the
-- finances summary for the current term. Reapplying is safe.

alter table public.academic_terms
  add column if not exists is_current boolean not null default false;

alter table public.academic_terms
  add column if not exists opening_cents bigint not null default 0
  check (opening_cents >= 0);

create unique index if not exists academic_terms_one_current_per_council
  on public.academic_terms (council_id)
  where is_current;

-- Backfill: the published term holding today (Manila) becomes current. When
-- no published term holds today, the latest published term wins.
with ranked as (
  select
    id,
    row_number() over (
      order by
        case when publication_status = 'published'
          and starts_on <= ((now() at time zone 'Asia/Manila')::date)
          and ends_on >= ((now() at time zone 'Asia/Manila')::date)
        then 0 else 1 end,
        starts_on desc
    ) as position
  from public.academic_terms
  where council_id = 'fte-ssc'
)
update public.academic_terms as terms
set is_current = (ranked.position = 1 and terms.publication_status = 'published')
from ranked
where terms.id = ranked.id
  and terms.council_id = 'fte-ssc'
  and not exists (
    select 1 from public.academic_terms as flagged
    where flagged.council_id = 'fte-ssc'
      and flagged.is_current
  );