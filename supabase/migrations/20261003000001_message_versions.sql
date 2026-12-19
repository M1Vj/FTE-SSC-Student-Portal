-- Lane DAL4: messages predate the correction version stamp, so
-- compare-and-swap status writes had nothing to predicate on. Backfill the
-- column (existing rows read as now()) and keep it moving with the shared
-- trigger, so EVERY writer bumps the generation, not just the admin writers.
-- No status RPC: like records and expenses, the store sends the rendered
-- version as an updated_at equality predicate on the conditional PATCH, and
-- zero rows mean conflict. Reapplying is safe. Rehearse on disposable
-- PostgreSQL before release.

alter table public.messages
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists messages_touch_updated_at on public.messages;
create trigger messages_touch_updated_at
  before update on public.messages
  for each row execute function public.touch_updated_at();
