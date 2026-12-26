-- Apply before deploying the store that sends x-admin-current-term. Retire
-- older app instances before relying on this guard. Historical imports and
-- Trash restores intentionally omit the header, even when audited.
begin;

create function public.guard_current_term_create()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  decision_date date;
  current_term_id text;
begin
  if not (headers ? 'x-admin-current-term') then
    return new;
  end if;

  -- Serialize with admin_manage_term. Resolve the Manila date after waiting
  -- for the lock, then hold the lock until the insert transaction ends.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id from public.academic_terms
  where council_id = 'fte-ssc' and publication_status = 'published'
    and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
  order by is_current desc, starts_on desc, id desc limit 1;
  if new.council_id is distinct from 'fte-ssc'
    or new.term_id is distinct from (headers ->> 'x-admin-current-term')
    or current_term_id is null or new.term_id is distinct from current_term_id then
    raise exception using errcode = 'PT409', message = 'creation_term_changed';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_current_term_create()
  from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;

create trigger expenses_guard_current_term_create before insert on public.expenses
  for each row execute function public.guard_current_term_create();
create trigger official_records_guard_current_term_create before insert on public.official_records
  for each row execute function public.guard_current_term_create();

commit;
