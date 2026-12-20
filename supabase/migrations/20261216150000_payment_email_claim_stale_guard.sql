begin;
drop function public.council_payment_email_claim(uuid, jsonb, boolean);
create function public.council_payment_email_claim(
  p_id uuid,
  p_data jsonb,
  p_retry boolean,
  p_expected_attempt text default null,
  p_expected_status text default null,
  p_expected_unconfirmed boolean default null,
  p_require_match boolean default false
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  old_data jsonb;
  old_unconfirmed boolean;
  checked boolean := coalesce(p_require_match, false);
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('council-payment-email:' || p_id::text, 0)
  );
  if not exists(
    select 1 from public.council_payment_submissions
    where id = p_id and payment_status = 'verified'
      and data ->> 'receiptEmailConsent' = 'true'
      and nullif(data -> 'identity' ->> 'email', '') is not null
  ) then
    raise exception 'receipt email not eligible';
  end if;

  select data into old_data
  from public.council_payment_email_deliveries
  where submission_id = p_id
  for update;

  if checked then
    if p_expected_status is null then
      return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
    end if;
    if p_expected_status = 'none' then
      if p_expected_attempt is not null or p_expected_unconfirmed is true or old_data is not null then
        return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
      end if;
    elsif p_expected_status in ('sending', 'sent', 'failed') then
      if nullif(p_expected_attempt, '') is null or p_expected_unconfirmed is null or old_data is null then
        return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
      end if;
      if (old_data ->> 'attempt') is distinct from p_expected_attempt
        or (old_data ->> 'status') is distinct from p_expected_status
      then
        return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
      end if;
      old_unconfirmed := case
        when pg_catalog.jsonb_typeof(old_data -> 'unconfirmed') = 'boolean'
          then (old_data ->> 'unconfirmed')::boolean
        else false
      end;
      if old_unconfirmed is distinct from p_expected_unconfirmed then
        return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
      end if;
    else
      return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
    end if;
  end if;

  if old_data is not null and not coalesce(p_retry, false) then
    if checked then
      return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'stale', 'delivery', old_data);
    end if;
    return null;
  end if;

  if old_data is not null
    and old_data ->> 'status' = 'sending'
    and (old_data ->> 'at')::timestamptz > pg_catalog.clock_timestamp() - interval '1 minute'
  then
    if checked then
      return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'cooldown', 'delivery', old_data);
    end if;
    return null;
  end if;

  insert into public.council_payment_email_deliveries(submission_id, data)
  values (p_id, p_data)
  on conflict (submission_id) do update set data = excluded.data;

  if checked then
    return pg_catalog.jsonb_build_object('claimed', true, 'reason', null, 'delivery', p_data);
  end if;
  return p_data;
end;
$$;
create or replace function public.council_payment_email_finish(p_id uuid, p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('council-payment-email:' || p_id::text, 0)
  );
  perform 1
  from public.council_payment_email_deliveries
  where submission_id = p_id
  for update;
  update public.council_payment_email_deliveries
  set data = p_data
  where submission_id = p_id
    and (data ->> 'attempt') = (p_data ->> 'attempt');
end;
$$;
revoke all on function
  public.council_payment_email_claim(uuid, jsonb, boolean, text, text, boolean, boolean),
  public.council_payment_email_finish(uuid, jsonb)
  from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;
grant execute on function
  public.council_payment_email_claim(uuid, jsonb, boolean, text, text, boolean, boolean),
  public.council_payment_email_finish(uuid, jsonb)
  to service_role;
notify pgrst, 'reload schema';
commit;
