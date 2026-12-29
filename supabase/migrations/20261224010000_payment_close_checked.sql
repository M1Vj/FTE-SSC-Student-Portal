-- Apply before deploying the close_checked HTTP action. Refresh the PostgREST
-- schema cache and retire old app instances before relying on this protection.
-- The existing service-only RPC remains compatible with earlier callers. The
-- updated application must never retry a failed checked close through it.
begin;
create function public.council_payment_close_checked(
  p_id uuid, p_version integer, p_reason text, p_actor text,
  p_expected_payable_version integer,
  p_expected_verified_cents bigint, p_expected_remitted_cents bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
  event jsonb;
begin
  if p_version is null or p_version < 1
    or p_expected_payable_version is null or p_expected_payable_version < 1
    or p_expected_verified_cents is null or p_expected_verified_cents < 0
    or p_expected_remitted_cents is null or p_expected_remitted_cents < 0
  then raise exception 'invalid collection review'; end if;

  -- The existing close locks the payable through transaction end, checks the
  -- records version and pending proofs, and computes the effective remittances.
  -- Validate that exact audit event under the lock. Raising here rolls back
  -- the payable, collection records and payment audit together.
  result := public.council_payment_collection_change(
    p_id, p_version, 'close', to_jsonb(p_reason), p_actor
  );
  event := result->'records'->'audit'->-1;
  if result->'payable'->'version' is distinct from to_jsonb(p_expected_payable_version + 1)
    or event->>'action' is distinct from 'close'
    or event->'verifiedCents' is distinct from to_jsonb(p_expected_verified_cents)
    or event->'remittedCents' is distinct from to_jsonb(p_expected_remitted_cents)
    or event->'varianceCents' is distinct from to_jsonb(p_expected_verified_cents - p_expected_remitted_cents)
  then raise exception 'stale collection review'; end if;
  return result;
end;
$$;
revoke all on function public.council_payment_close_checked(uuid,integer,text,text,integer,bigint,bigint)
  from public, anon, authenticated;
grant execute on function public.council_payment_close_checked(uuid,integer,text,text,integer,bigint,bigint)
  to service_role;
commit;
