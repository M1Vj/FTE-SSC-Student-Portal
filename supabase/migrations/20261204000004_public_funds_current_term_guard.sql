-- Replace the existing RPC in place and explicitly enforce service-role-only grants.
begin;

create or replace function public.admin_set_public_funds(
  p_term_id text,
  p_expected_updated_at timestamptz,
  p_opening_cents bigint,
  p_inflow_cents bigint,
  p_committed_cents bigint,
  p_spent_override_cents bigint,
  p_spent_note text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  decision_date date;
  current_term_id text;
  prior jsonb;
  saved jsonb;
  request_headers jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
begin
  if p_expected_updated_at is null or
    (p_opening_cents between 0 and 10000000000) is not true or
    (p_inflow_cents between 0 and 10000000000) is not true or
    (p_committed_cents between 0 and 10000000000) is not true or
    (p_spent_override_cents is not null and p_spent_override_cents not between 0 and 10000000000) or
    (p_spent_override_cents is null and p_spent_note is not null) or
    (p_spent_override_cents is not null and (
      p_spent_note is null or char_length(p_spent_note) > 200 or
      p_spent_note !~ '[^[:space:]]' or p_spent_note ~ '[[:cntrl:]]'
    ))
  then
    raise exception using errcode = '22023', message = 'invalid_public_funds';
  end if;

  -- Lock in the same order as admin_manage_term.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  perform 1 from public.academic_terms where id = p_term_id and council_id = 'fte-ssc' for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'public_funds_term_not_found';
  end if;
  perform 1 from public.term_funds where term_id = p_term_id for update;
  -- Use the Manila date after waiting for locks, including a wait across midnight.
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id from public.academic_terms
  where council_id = 'fte-ssc' and publication_status = 'published'
    and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
  order by is_current desc, starts_on desc, id desc
  limit 1;
  if current_term_id is distinct from p_term_id then
    raise exception using errcode = 'PT409', message = 'public_funds_term_changed';
  end if;

  prior := public.admin_get_public_funds(p_term_id);
  if (prior ->> 'updatedAt')::timestamptz is distinct from p_expected_updated_at then
    raise exception using errcode = 'PT409', message = 'public_funds_conflict';
  end if;

  if p_opening_cents + p_inflow_cents - p_committed_cents <
    coalesce(p_spent_override_cents, (prior ->> 'publishedSpentCents')::numeric)
  then
    raise exception using errcode = '22023', message = 'negative_public_balance';
  end if;

  update public.academic_terms set opening_cents = p_opening_cents
  where id = p_term_id;

  insert into public.term_funds (
    term_id, inflow_cents, committed_cents, spent_override_cents, spent_note, updated_at
  ) values (
    p_term_id, p_inflow_cents, p_committed_cents, p_spent_override_cents,
    btrim(p_spent_note), clock_timestamp()
  )
  on conflict (term_id) do update set
    inflow_cents = excluded.inflow_cents,
    committed_cents = excluded.committed_cents,
    spent_override_cents = excluded.spent_override_cents,
    spent_note = excluded.spent_note;

  saved := public.admin_get_public_funds(p_term_id);
  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id
  ) values (
    coalesce(nullif(btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text),
    'term_funds.update', 'term_funds', p_term_id, prior, saved,
    nullif(btrim(request_headers ->> 'x-request-id'), '')
  );
  return saved;
end;
$$;

revoke all on function public.admin_set_public_funds(
  text, timestamptz, bigint, bigint, bigint, bigint, text
) from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;
grant execute on function public.admin_set_public_funds(
  text, timestamptz, bigint, bigint, bigint, bigint, text
) to service_role;

notify pgrst, 'reload schema';
commit;
