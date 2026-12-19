begin;

create or replace function public.admin_payable_media_paths(p_config jsonb)
returns setof text language sql immutable set search_path = '' as $$
  select p_config ->> 'coverUrl'
  union all
  select method ->> 'qrUrl'
    from jsonb_array_elements(case when jsonb_typeof(p_config -> 'methods') = 'array'
      then p_config -> 'methods' else '[]'::jsonb end) as method;
$$;
revoke all on function public.admin_payable_media_paths(jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.guard_council_payment_audit_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if TG_OP = 'DELETE' and current_setting('fte.hard_delete_payment_audit', true) = 'on'
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
        where oid = to_regprocedure('public.admin_hard_delete_stage2(text,uuid,integer,text,text,text)')
    )
  then
    return OLD;
  end if;
  raise exception 'admin_audit_log is append-only';
end;
$$;
revoke all on function public.guard_council_payment_audit_mutation()
  from public, anon, authenticated, service_role;
drop trigger if exists council_payment_audit_append_only on public.council_payment_audit;
create trigger council_payment_audit_append_only before update or delete
  on public.council_payment_audit for each row
  execute function public.guard_council_payment_audit_mutation();

create or replace function public.admin_hard_delete_stage2(
  p_kind text,
  p_id uuid,
  p_expected_version integer,
  p_confirmation text,
  p_actor text,
  p_reason text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  parent_id uuid;
  target_data jsonb;
  target_label text;
  target_version integer;
  audit_prior text;
  proof_paths text[] := array[]::text[];
  media_paths text[] := array[]::text[];
  excuse_paths text[] := array[]::text[];
  storage_paths jsonb;
begin
  if nullif(btrim(p_actor), '') is null or p_id is null or p_confirmation is null
    or coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'Provide an item, confirmation and a reason of 10 to 500 characters.' using errcode = 'PT422';
  end if;

  case p_kind
    when 'payable' then
      perform pg_advisory_xact_lock(hashtextextended('fte-ssc:hard-delete-payment', 0));
      select config, config ->> 'title', version into target_data, target_label, target_version
        from public.council_payables where id = p_id for update;
    when 'payment_submission' then
      perform pg_advisory_xact_lock(hashtextextended('fte-ssc:hard-delete-payment', 0));
      perform 1 from public.council_payables where id = (
        select payable_id from public.council_payment_submissions where id = p_id
      ) for update;
      select data, reference, version, payable_id
        into target_data, target_label, target_version, parent_id
        from public.council_payment_submissions where id = p_id for update;
    when 'attendance_event' then
      select data, data ->> 'title', revision into target_data, target_label, target_version
        from public.event_attendance_events where id = p_id for update;
      parent_id := p_id;
    when 'attendance_excuse' then
      perform 1 from public.event_attendance_events where id = (
        select event_id from public.event_attendance_excuses where id = p_id
      ) for update;
      select data, coalesce(data -> 'student' ->> 'name', student_id),
        (data ->> 'revision')::integer, event_id
        into target_data, target_label, target_version, parent_id
        from public.event_attendance_excuses where id = p_id for update;
    else
      raise exception 'Choose a deletable item.' using errcode = 'PT422';
  end case;

  if target_data is null then
    raise exception 'This item was not found.' using errcode = 'PT404';
  end if;
  target_label := coalesce(nullif(target_label, ''), 'DELETE');
  if target_label is distinct from p_confirmation then
    raise exception 'The confirmation does not match this item.' using errcode = 'PT422';
  end if;
  if p_expected_version is null or target_version is distinct from p_expected_version then
    raise exception 'Someone changed this item. Reload and review.' using errcode = 'PT409';
  end if;

  if p_kind in ('payable', 'payment_submission') then
    if p_kind = 'payable' then
      perform 1 from public.council_payment_submissions where payable_id = p_id for update;
    end if;
    audit_prior := current_setting('fte.hard_delete_payment_audit', true);
    perform set_config('fte.hard_delete_payment_audit', 'on', true);
    with purged as (
      delete from public.council_payment_audit
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and submission_id = p_id)
        returning detail
    )
    select coalesce(array_agg(path), array[]::text[]) into media_paths
      from purged
      cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
      cross join lateral public.admin_payable_media_paths(snapshots.config) as path
      where p_kind = 'payable';
    perform set_config('fte.hard_delete_payment_audit', coalesce(audit_prior, 'off'), true);

    delete from public.council_payment_email_deliveries
      where submission_id in (select id from public.council_payment_submissions
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and id = p_id));
    with purged as (
      delete from public.council_payment_submissions
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and id = p_id)
        returning data
    )
    select coalesce(array_agg(data ->> 'proofPath'), array[]::text[]),
      media_paths || coalesce(array_agg(data -> 'method' ->> 'qrUrl')
        filter (where p_kind = 'payable'), array[]::text[])
      into proof_paths, media_paths from purged;
    if p_kind = 'payable' then
      media_paths := media_paths || array(select public.admin_payable_media_paths(target_data));
      delete from public.council_payment_collection_records where payable_id = p_id;
      delete from public.council_payables where id = p_id;
    end if;
    proof_paths := array(select distinct path from unnest(proof_paths) as path
      where nullif(path, '') is not null and not exists (
        select 1 from public.council_payment_submissions where data ->> 'proofPath' = path
      ));
    delete from public.council_payment_proof_observations where path = any(proof_paths);
    media_paths := array(select distinct candidate.path from unnest(media_paths) as candidate(path)
      where nullif(candidate.path, '') is not null
        and not exists (select 1 from public.council_payables payable
          cross join lateral public.admin_payable_media_paths(payable.config) as ref
          where ref = candidate.path)
        and not exists (select 1 from public.council_payment_submissions
          where data -> 'method' ->> 'qrUrl' = candidate.path)
        and not exists (select 1 from public.council_payment_audit
          cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
          cross join lateral public.admin_payable_media_paths(snapshots.config) as ref
          where ref = candidate.path)
        and not exists (select 1 from public.admin_hard_delete_media_refs ref
          where ref.path = candidate.path)
    );
  else
    with purged as (
      delete from public.event_attendance_audit
        where event_id = parent_id and (p_kind = 'attendance_event'
          or (action like 'excuse-%' and snapshot ->> 'id' = p_id::text))
        returning action, snapshot
    )
    select coalesce(array_agg(coalesce(snapshot -> 'attachment' ->> 'key',
      case when action = 'excuse-attachment-purge'
        then parent_id::text || '/' || (snapshot ->> 'id') end)), array[]::text[])
      into excuse_paths from purged where action like 'excuse-%';

    with purged as (
      delete from public.event_attendance_excuses
        where event_id = parent_id and (p_kind = 'attendance_event' or id = p_id)
        returning data
    )
    select excuse_paths || coalesce(array_agg(data -> 'attachment' ->> 'key'), array[]::text[])
      into excuse_paths from purged;
    if p_kind = 'attendance_event' then
      delete from public.event_attendance_attempts where event_id = p_id;
      delete from public.event_attendance_records where event_id = p_id;
      delete from public.event_attendance_prepared_devices where event_id = p_id;
      delete from public.event_attendance_registration_limits where event_id = p_id;
      delete from public.event_attendance_registrations where event_id = p_id;
      delete from public.event_attendance_events where id = p_id;
    end if;
    excuse_paths := array(select distinct path from unnest(excuse_paths) as path
      where nullif(path, '') is not null and not exists (
        select 1 from public.event_attendance_excuses where data -> 'attachment' ->> 'key' = path
      ));
  end if;

  insert into public.admin_tombstones (entity_kind, entity_id, label, actor, reason)
    values (p_kind, p_id::text, target_label, btrim(p_actor), btrim(p_reason));

  select coalesce(jsonb_agg(path order by path), '[]'::jsonb) into storage_paths
    from unnest(media_paths
      || array(select 'council-payment-proofs/' || path from unnest(proof_paths) as path)
      || array(select 'event-attendance-excuses/' || path from unnest(excuse_paths) as path)
    ) as path;
  return jsonb_build_object('id', p_id, 'label', target_label, 'storagePaths', storage_paths);
end;
$$;

revoke all on function public.admin_hard_delete_stage2(text, uuid, integer, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_hard_delete_stage2(text, uuid, integer, text, text, text)
  to service_role;
commit;
