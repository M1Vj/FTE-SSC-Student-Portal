-- H2/M1: monotonic compare-and-swap generation for officer accounts.
-- Wall-clock updated_at has millisecond resolution, so two writers in the
-- same millisecond both pass an updated_at predicate and the loser silently
-- overwrites the winner (access-off vs invite-resend). Every account
-- mutation now checks version and bumps it, so exactly one winner commits.
-- Reapplying is safe. Rehearse on disposable PostgreSQL before release.
-- Lock semantics: https://www.postgresql.org/docs/current/explicit-locking.html

alter table public.admin_accounts
  add column if not exists version integer not null default 1
  check (version >= 1);

-- Same claim contract as 20260929000008, plus the version bump. The token,
-- active-state and expiry predicates are unchanged: setup still never
-- reactivates a revoked account.
create or replace function public.admin_complete_setup(
  p_account uuid,
  p_token_hash text,
  p_password_hash text
)
returns setof public.admin_accounts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  previous public.admin_accounts%rowtype;
  claimed public.admin_accounts%rowtype;
begin
  if p_account is null
     or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_password_hash is null
     or p_password_hash !~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$' then
    return;
  end if;

  -- Waiting claimants see the updated row before checking the consumed token.
  select * into previous
    from public.admin_accounts
    where id = p_account and council_id = 'fte-ssc'
    for update;
  if not found then
    return;
  end if;
  if not previous.active
     or previous.setup_token_hash is distinct from p_token_hash
     or previous.setup_expires_at is null
     or previous.setup_expires_at <= clock_timestamp() then
    return;
  end if;

  update public.admin_accounts
    set password_hash = p_password_hash,
        setup_token_hash = null,
        setup_expires_at = null,
        session_epoch = session_epoch + 1,
        version = version + 1,
        last_sign_in_at = clock_timestamp(),
        updated_at = clock_timestamp()
    where id = previous.id
    returning * into claimed;

  -- Explicit allowlist: never serialize the account row or credential fields.
  -- An audit failure propagates, rolling back the credential change as well.
  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id
  ) values (
    claimed.email, 'account.setup', 'account', claimed.id::text,
    jsonb_build_object(
      'active', previous.active,
      'sessionEpoch', previous.session_epoch,
      'setupPending', true
    ),
    jsonb_build_object(
      'active', claimed.active,
      'sessionEpoch', claimed.session_epoch,
      'setupPending', false
    ),
    gen_random_uuid()::text
  );
  return next claimed;
end;
$$;

revoke all on function public.admin_complete_setup(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_complete_setup(uuid, text, text)
  to service_role;
