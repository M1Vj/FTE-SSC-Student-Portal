alter table public.officers
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists officers_touch_updated_at on public.officers;
create trigger officers_touch_updated_at
  before update on public.officers
  for each row execute function public.touch_updated_at();
