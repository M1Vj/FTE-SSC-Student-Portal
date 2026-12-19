begin;

create or replace function public.admin_hard_delete_scoped(
  p_kind text,
  p_id text,
  p_term_id text,
  p_expected_updated_at timestamptz,
  p_actor text,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  decision_date date;
  current_term_id text;
begin
  if p_kind is null or p_kind not in ('project', 'expense', 'record', 'meeting', 'officer')
    or p_term_id is null or p_term_id = '' then
    raise exception 'Choose a deletable item and academic term.' using errcode = 'PT422';
  end if;

  -- Match admin_manage_term's effective term after taking its lifecycle lock.
  -- The transaction holds the lock through the exact-term delete.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id
    from public.academic_terms
    where council_id = 'fte-ssc' and publication_status = 'published'
      and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
    order by is_current desc, starts_on desc, id desc limit 1;
  if current_term_id is distinct from p_term_id then
    raise exception 'The current academic term changed.' using errcode = 'PT409';
  end if;

  return public.admin_hard_delete(
    p_kind, p_id, p_term_id, p_expected_updated_at, p_actor, p_reason
  );
end;
$$;

revoke all on function public.admin_hard_delete_scoped(text, text, text, timestamptz, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_hard_delete_scoped(text, text, text, timestamptz, text, text)
  to service_role;

notify pgrst, 'reload schema';

commit;
