-- Lane DAL2 items R3/E1: expenses and official_records predate the
-- correction version stamp, so conditional writes had nothing to predicate
-- on. Backfill the column (existing rows read as now()) and keep it moving
-- with a trigger, so EVERY writer bumps the generation, not just the admin
-- writers. Reapplying is safe. Rehearse on disposable PostgreSQL before release.

alter table public.expenses
  add column if not exists updated_at timestamptz not null default now();
alter table public.official_records
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists expenses_touch_updated_at on public.expenses;
create trigger expenses_touch_updated_at
  before update on public.expenses
  for each row execute function public.touch_updated_at();

drop trigger if exists official_records_touch_updated_at on public.official_records;
create trigger official_records_touch_updated_at
  before update on public.official_records
  for each row execute function public.touch_updated_at();
