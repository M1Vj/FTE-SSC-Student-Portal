begin;

alter table public.admin_trash
  add column row_revision bigint not null default 1;

create function admin_trash_private.bump_row_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status
    or new.objects is distinct from old.objects
    or new.storage_lease is distinct from old.storage_lease
    or new.storage_lease_until is distinct from old.storage_lease_until
    or new.expires_at is distinct from old.expires_at
    or new.snapshot is distinct from old.snapshot
    or new.survivors is distinct from old.survivors
    or new.audit_rows is distinct from old.audit_rows
  then
    new.row_revision := old.row_revision + 1;
  end if;
  return new;
end;
$$;

create trigger admin_trash_bump_revision
  before update on public.admin_trash
  for each row execute function admin_trash_private.bump_row_revision();

create table public.admin_trash_empty_confirmations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  actor text not null,
  items jsonb not null,
  item_count integer not null check (item_count >= 0),
  total_eligible integer not null check (total_eligible >= 0),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  expires_at timestamptz not null default pg_catalog.clock_timestamp() + interval '15 minutes',
  status text not null default 'pending' check (status in ('pending', 'committed')),
  committed_at timestamptz,
  receipt jsonb
);

create index admin_trash_empty_confirmations_expires_idx
  on public.admin_trash_empty_confirmations (expires_at);
alter table public.admin_trash_empty_confirmations enable row level security;
revoke all on public.admin_trash_empty_confirmations from public, anon, authenticated, service_role;

create function admin_trash_private.item_media_refs(p_item public.admin_trash) returns setof text
language sql stable set search_path = '' as $$
  select distinct reference from (
    select admin_trash_private.row_media_refs(entry ->> 'table', entry -> 'row') as reference
    from pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(p_item.snapshot -> 'rows') = 'array'
        then p_item.snapshot -> 'rows' else '[]'::jsonb end
    ) entry
    union all
    select admin_trash_private.row_media_refs(
      entry ->> 'table',
      coalesce(entry -> 'key', '{}'::jsonb) || coalesce(entry -> 'before', '{}'::jsonb)
    ) as reference
    from pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(p_item.survivors) = 'array'
        then p_item.survivors else '[]'::jsonb end
    ) entry
  ) refs
  where reference is not null and reference <> ''
$$;

create function admin_trash_private.normalize_media_ref(
  p_ref text, p_origin text
) returns table(bucket text, path text)
language sql immutable set search_path = '' as $$
  with vars as (
    select
      '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'::text as uuid_path,
      nullif(pg_catalog.rtrim(coalesce(p_origin, ''), '/'), '') as origin
  ), resolved as (
    select
      vars.uuid_path,
      case
        when vars.origin is not null
        then admin_trash_private.managed_media_key(p_ref, vars.origin)
      end as media_key
    from vars
  ), normalized as (
    select case
      when p_ref ~ ('^officer-portraits/[A-Za-z0-9_-]+/' || resolved.uuid_path || '\.(jpg|jpeg|png|webp)$')
        then array['officer-portraits', pg_catalog.substr(p_ref, pg_catalog.length('officer-portraits/') + 1)]
      when p_ref ~ ('^council-documents/' || resolved.uuid_path || '\.(pdf|jpg|png|webp)$')
        then array['council-documents', pg_catalog.substr(p_ref, pg_catalog.length('council-documents/') + 1)]
      when p_ref ~ ('^council-payment-proofs/' || resolved.uuid_path || '/' || resolved.uuid_path || '\.(pdf|jpg|png|webp)$')
        then array['council-payment-proofs', pg_catalog.substr(p_ref, pg_catalog.length('council-payment-proofs/') + 1)]
      when p_ref ~ ('^event-attendance-excuses/' || resolved.uuid_path || '/' || resolved.uuid_path || '$')
        then array['event-attendance-excuses', pg_catalog.substr(p_ref, pg_catalog.length('event-attendance-excuses/') + 1)]
      when resolved.media_key is not null
        then array['admin-public-media', resolved.media_key]
      end as parts
    from resolved
  )
  select parts[1] as bucket, parts[2] as path
  from normalized
  where parts is not null
$$;

create function admin_trash_private.retain_shared_objects(
  p_purging_ids uuid[], p_cutoff timestamptz, p_interactive boolean
) returns table(trash_id uuid, kept_paths jsonb, deferred boolean)
language plpgsql set search_path = '' as $$
declare
  donor public.admin_trash%rowtype;
  recipient public.admin_trash%rowtype;
  object_entry record;
  ref text;
  remaining_objects jsonb;
  transferred_paths jsonb;
  transfers jsonb;
  transfer_entry jsonb;
  donor_deferred boolean;
  transferred_object jsonb;
  recipient_origin text;
begin
  if p_purging_ids is null or pg_catalog.cardinality(p_purging_ids) = 0 then
    return;
  end if;

  for donor in
    select * from public.admin_trash
    where id = any(p_purging_ids)
    order by id
  loop
    remaining_objects := '[]'::jsonb;
    transferred_paths := '[]'::jsonb;
    transfers := '[]'::jsonb;
    donor_deferred := false;

    for object_entry in
      select value as object, position
      from pg_catalog.jsonb_array_elements(donor.objects) with ordinality as elem(value, position)
      order by position
    loop
      if admin_trash_private.live_object(object_entry.object, donor.storage_origin) then
        remaining_objects := remaining_objects || pg_catalog.jsonb_build_array(object_entry.object);
        continue;
      end if;

      if coalesce(object_entry.object ->> 'state', '') not in ('moved', 'pending') then
        remaining_objects := remaining_objects || pg_catalog.jsonb_build_array(object_entry.object);
        continue;
      end if;

      ref := admin_trash_private.object_reference(object_entry.object, donor.storage_origin);
      recipient := null;
      if ref is not null then
        select * into recipient
        from public.admin_trash candidate
        where candidate.id <> donor.id
          and not (candidate.id = any(p_purging_ids))
          and candidate.status = 'trashed'
          and candidate.expires_at > p_cutoff
          and (
            object_entry.object ->> 'bucket' <> 'admin-public-media'
            or (
              donor.storage_origin is not null
              and (candidate.storage_origin is null or candidate.storage_origin = donor.storage_origin)
            )
          )
          and exists (
            select 1 from admin_trash_private.item_media_refs(candidate) candidate_ref
            where admin_trash_private.object_matches(object_entry.object, donor.storage_origin, candidate_ref)
          )
          and not exists (
            select 1 from pg_catalog.jsonb_array_elements(candidate.objects) cand_obj
            where cand_obj ->> 'bucket' = object_entry.object ->> 'bucket'
              and cand_obj ->> 'path' = object_entry.object ->> 'path'
              and cand_obj ->> 'trash_path' is distinct from (object_entry.object ->> 'trash_path')
              and cand_obj ->> 'state' = 'moved'
          )
        order by coalesce(candidate.storage_lease_until > p_cutoff, false) asc,
          candidate.expires_at desc,
          candidate.id asc
        limit 1
        for update;
      end if;

      if recipient.id is not null then
        if recipient.storage_lease_until > p_cutoff then
          if p_interactive then
            raise exception 'A shared file is still being processed. Try again in a moment.'
              using errcode = 'PT409';
          end if;
          donor_deferred := true;
          exit;
        end if;
        transferred_object := object_entry.object || pg_catalog.jsonb_build_object(
          'source_trash_id',
          coalesce(nullif(object_entry.object ->> 'source_trash_id', ''), donor.id::text)
        );
        transfers := transfers || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
          'recipient_id', recipient.id,
          'ref', ref,
          'object', transferred_object
        ));
        transferred_paths := transferred_paths || pg_catalog.jsonb_build_array(
          object_entry.object ->> 'trash_path'
        );
      else
        remaining_objects := remaining_objects || pg_catalog.jsonb_build_array(object_entry.object);
      end if;
    end loop;

    if donor_deferred then
      trash_id := donor.id;
      kept_paths := '[]'::jsonb;
      deferred := true;
      return next;
      continue;
    end if;

    if pg_catalog.jsonb_array_length(transfers) > 0 then
      for transfer_entry in
        select value from pg_catalog.jsonb_array_elements(transfers)
      loop
        select * into recipient
        from public.admin_trash
        where id = (transfer_entry ->> 'recipient_id')::uuid
        for update;

        transferred_object := transfer_entry -> 'object';
        ref := transfer_entry ->> 'ref';
        recipient_origin := case
          when transferred_object ->> 'bucket' = 'admin-public-media'
          then coalesce(recipient.storage_origin, donor.storage_origin)
          else recipient.storage_origin
        end;

        if not exists (
          select 1 from pg_catalog.jsonb_array_elements(recipient.objects) existing_obj
          where existing_obj ->> 'bucket' = transferred_object ->> 'bucket'
            and existing_obj ->> 'path' = transferred_object ->> 'path'
            and existing_obj ->> 'trash_path' = transferred_object ->> 'trash_path'
            and (
              existing_obj ->> 'state' = 'moved'
              or transferred_object ->> 'state' <> 'moved'
            )
        ) then
          update public.admin_trash
          set objects = coalesce(
              (
                select pg_catalog.jsonb_agg(existing_obj)
                from pg_catalog.jsonb_array_elements(recipient.objects) existing_obj
                where not (
                  existing_obj ->> 'bucket' = transferred_object ->> 'bucket'
                  and existing_obj ->> 'path' = transferred_object ->> 'path'
                )
              ),
              '[]'::jsonb
            ) || pg_catalog.jsonb_build_array(transferred_object),
            storage_origin = recipient_origin
          where id = recipient.id;
        end if;
      end loop;

      update public.admin_trash
      set objects = remaining_objects
      where id = donor.id;
    end if;

    trash_id := donor.id;
    kept_paths := transferred_paths;
    deferred := false;
    return next;
  end loop;
end;
$$;

create or replace function admin_trash_private.reclaim_objects(p_id uuid, p_refs text[]) returns jsonb
language plpgsql set search_path = '' as $$
declare
  donor record;
  transferred jsonb := '[]';
begin
  if pg_catalog.cardinality(p_refs) = 0 then return transferred; end if;
  for donor in
    select id, status, storage_lease_until, objects, storage_origin from public.admin_trash item
    where id <> p_id and status in ('trashed', 'purging')
      and exists (
        select 1 from pg_catalog.jsonb_array_elements(item.objects) object
        where exists (select 1 from pg_catalog.unnest(p_refs) any_ref(path)
          where admin_trash_private.object_matches(object, item.storage_origin, any_ref.path))
      )
    order by id for update
  loop
    if donor.storage_lease_until > pg_catalog.clock_timestamp() then
      raise exception 'A shared file is still moving. Try restoring again in a moment.' using errcode = 'PT409';
    end if;
    transferred := transferred || (
      select coalesce(pg_catalog.jsonb_agg(
        object || pg_catalog.jsonb_build_object(
          'source_trash_id',
          coalesce(nullif(object ->> 'source_trash_id', ''), donor.id::text)
        )
      ), '[]')
      from pg_catalog.jsonb_array_elements(donor.objects) object
      where exists (select 1 from pg_catalog.unnest(p_refs) any_ref(path)
        where admin_trash_private.object_matches(object, donor.storage_origin, any_ref.path))
    );
    update public.admin_trash set objects = (
      select coalesce(pg_catalog.jsonb_agg(object), '[]') from pg_catalog.jsonb_array_elements(donor.objects) object
      where not exists (select 1 from pg_catalog.unnest(p_refs) any_ref(path)
        where admin_trash_private.object_matches(object, donor.storage_origin, any_ref.path))
    ) where id = donor.id;
  end loop;
  return transferred;
end;
$$;

create or replace function public.admin_trash_restore(p_id uuid, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item public.admin_trash%rowtype;
  entry jsonb;
  relation pg_catalog.regclass;
  assignments text;
  key_match text;
  changed integer;
  skipped jsonb := '[]';
  captured_parents jsonb;
  conflict_name text;
  restored_refs text[] := array[]::text[];
  reclaim_refs text[] := array[]::text[];
  restored_row jsonb;
  return_objects jsonb;
  header_origin text;
  effective_origin text;
  verify_objects jsonb := '[]'::jsonb;
begin
  if nullif(pg_catalog.btrim(p_actor), '') is null then
    raise exception 'An administrator is required.' using errcode = 'PT422';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));
  select * into item from public.admin_trash where id = p_id for update;
  if not found then
    raise exception 'This trash item was not found.' using errcode = 'PT404';
  end if;
  if item.status = 'restored' and item.objects @> '[{"state":"return_pending"}]' then
    return pg_catalog.jsonb_build_object('trashId', p_id, 'kind', item.kind, 'objects', item.objects,
      'skippedLinks', item.restore_skipped_links);
  end if;
  if item.status <> 'trashed' or item.expires_at <= pg_catalog.clock_timestamp() then
    raise exception 'This trash item is no longer available to restore.' using errcode = 'PT409';
  end if;
  if item.storage_lease_until > pg_catalog.clock_timestamp() then
    raise exception 'Files are still moving to Trash. Try restoring again in a moment.' using errcode = 'PT409';
  end if;
  if item.snapshot ->> 'schema' is distinct from '1' then
    raise exception 'This trash snapshot version cannot be restored.' using errcode = 'PT409';
  end if;

  if item.kind in ('term', 'uploaded_document', 'legacy_document') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:terms', 0));
  end if;
  if item.kind in ('term', 'payable', 'payment_submission') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:hard-delete-payment', 0));
  end if;
  if item.kind = 'term' then
    perform 1 from public.clearance_roster_revision where singleton for update;
  end if;
  if item.kind in ('expense', 'project', 'record') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('project_receipts:' || item.term_id, 0));
  end if;
  if item.kind <> 'term' and item.term_id is not null then
    perform 1 from public.academic_terms where id = item.term_id for key share;
    if not found then
      raise exception 'Restore % first.', coalesce(item.term_label, 'the academic term') using errcode = 'PT409';
    end if;
  end if;
  if item.expires_at <= pg_catalog.clock_timestamp() then
    raise exception 'This trash item is no longer available to restore.' using errcode = 'PT409';
  end if;

  update public.admin_trash set status = 'restoring' where id = p_id;
  perform pg_catalog.set_config('fte.trash_restore', p_id::text, true);
  captured_parents := admin_trash_private.captured_parents(item.snapshot -> 'rows');
  for entry in select value from pg_catalog.jsonb_array_elements(item.snapshot -> 'rows') loop
    relation := pg_catalog.format('public.%I', entry ->> 'table')::pg_catalog.regclass;
    if relation = 'public.clearance_roster_identities'::pg_catalog.regclass and exists (
      select 1 from public.clearance_roster_identities where student_id = entry -> 'row' ->> 'student_id'
    ) then continue; end if;
    perform admin_trash_private.preflight(item, relation, entry -> 'row', captured_parents);
  end loop;

  for entry in select value from pg_catalog.jsonb_array_elements(item.snapshot -> 'rows') with ordinality
    as captured(value, position) order by position desc
  loop
    relation := pg_catalog.format('public.%I', entry ->> 'table')::pg_catalog.regclass;
    restored_row := entry -> 'row';
    if relation = 'public.clearance_roster_identities'::pg_catalog.regclass and exists (
      select 1 from public.clearance_roster_identities where student_id = restored_row ->> 'student_id'
    ) then continue; end if;
    if relation = 'public.council_document_attachments'::pg_catalog.regclass then
      restored_row := restored_row || '{"removing":false}'::jsonb;
    elsif relation = 'public.finance_documents'::pg_catalog.regclass and restored_row ->> 'upload_bytes' is not null then
      restored_row := restored_row || '{"upload_removing":false}'::jsonb;
    end if;
    perform admin_trash_private.insert_row(relation, restored_row);
    restored_refs := restored_refs || array(select admin_trash_private.row_media_refs(entry ->> 'table', restored_row));
  end loop;

  for entry in select value from pg_catalog.jsonb_array_elements(item.survivors) loop
    relation := pg_catalog.format('public.%I', entry ->> 'table')::pg_catalog.regclass;
    if entry ->> 'table' = 'clearance_roster_revision' then
      -- The roster revision fences outstanding plans and must remain monotonic.
      update public.clearance_roster_revision set revision = revision + 1 where singleton;
      continue;
    end if;
    if entry ->> 'table' = 'council_payables' then
      perform 1 from public.council_payables
      where id = (entry -> 'key' ->> 'id')::uuid and nullif(config ->> 'closedOutAt', '') is not null
      for update;
      if found then
        skipped := skipped || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('table', entry ->> 'table', 'key', entry -> 'key'));
        continue;
      end if;
    end if;
    select pg_catalog.string_agg(pg_catalog.format('%I = previous.%I', key, key), ', ') into assignments
      from pg_catalog.jsonb_object_keys(entry -> 'before') key;
    if exists (select 1 from pg_catalog.pg_attribute where attrelid = relation and attname = 'version' and not attisdropped) then
      assignments := assignments || ', version = live.version + 1';
    end if;
    if relation = 'public.council_payables'::pg_catalog.regclass then
      assignments := 'config = pg_catalog.jsonb_set(previous.config, ''{version}'', pg_catalog.to_jsonb(live.version + 1)), version = live.version + 1';
    end if;
    if exists (select 1 from pg_catalog.pg_attribute where attrelid = relation and attname = 'updated_at' and not attisdropped) then
      assignments := assignments || ', updated_at = pg_catalog.clock_timestamp()';
    end if;
    select pg_catalog.string_agg(pg_catalog.format('live.%I = previous.%I', key, key), ' and ') into key_match
      from pg_catalog.jsonb_object_keys(entry -> 'key') key;
    execute pg_catalog.format('update %s live set %s from pg_catalog.jsonb_populate_record(null::%s, $1) previous
      where %s and admin_trash_private.row_matches(pg_catalog.to_jsonb(live), $2) returning pg_catalog.to_jsonb(live)',
      relation, assignments, relation, key_match)
      into restored_row using (entry -> 'key') || (entry -> 'before'), entry -> 'after';
    get diagnostics changed = row_count;
    if changed = 0 then
      skipped := skipped || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('table', entry ->> 'table', 'key', entry -> 'key'));
    else
      restored_refs := restored_refs || array(select admin_trash_private.row_media_refs(entry ->> 'table', restored_row));
    end if;
  end loop;

  for entry in select value from pg_catalog.jsonb_array_elements(item.audit_rows) loop
    relation := pg_catalog.format('public.%I', entry ->> 'table')::pg_catalog.regclass;
    if entry -> 'after' <> 'null'::jsonb then
      delete from public.admin_audit_log live
        where live.id = (entry -> 'key' ->> 'id')::uuid and pg_catalog.to_jsonb(live) = entry -> 'after';
      if not found then
        skipped := skipped || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('table', 'admin_audit_log', 'key', entry -> 'key'));
        continue;
      end if;
    end if;
    if entry -> 'row' <> 'null'::jsonb then
      perform admin_trash_private.insert_row(relation, entry -> 'row');
    end if;
  end loop;

  insert into public.admin_audit_log (actor, action, entity_type, entity_id, "after", reason)
    values (pg_catalog.btrim(p_actor), 'restore', item.kind, item.root_id,
      pg_catalog.jsonb_build_object('trashId', p_id, 'label', item.label), 'Restored from Trash');

  select coalesce(pg_catalog.array_agg(distinct ref), array[]::text[]) into reclaim_refs
  from pg_catalog.unnest(restored_refs) ref
  where not exists (
    select 1 from pg_catalog.jsonb_array_elements(item.objects) object
    where admin_trash_private.object_matches(object, item.storage_origin, ref)
  );

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_set(object, '{state}', '"return_pending"')), '[]') into return_objects
    from pg_catalog.jsonb_array_elements(item.objects || admin_trash_private.reclaim_objects(p_id, reclaim_refs)) object;

  begin
    header_origin := nullif(pg_catalog.rtrim(coalesce(
      nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb ->> 'x-admin-storage-origin',
      ''
    ), '/'), '');
  exception when others then
    header_origin := null;
  end;
  effective_origin := coalesce(item.storage_origin, header_origin);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('bucket', normalized.bucket, 'path', normalized.path)
      order by normalized.bucket, normalized.path
    ),
    '[]'::jsonb
  ) into verify_objects
  from (
    select distinct norm.bucket, norm.path
    from pg_catalog.unnest(restored_refs) raw_ref
    cross join lateral admin_trash_private.normalize_media_ref(raw_ref, effective_origin) norm
    where not exists (
      select 1 from pg_catalog.jsonb_array_elements(return_objects) object
      where object ->> 'bucket' = norm.bucket and object ->> 'path' = norm.path
    )
  ) normalized;

  update public.admin_trash set status = 'restored', restored_at = pg_catalog.clock_timestamp(),
    restored_by = pg_catalog.btrim(p_actor), snapshot = null, survivors = null, audit_rows = null,
    restore_skipped_links = skipped, objects = return_objects where id = p_id;
  perform pg_catalog.set_config('fte.trash_restore', '', true);
  return pg_catalog.jsonb_build_object('trashId', p_id, 'kind', item.kind, 'objects', return_objects, 'skippedLinks', skipped)
    || case
      when pg_catalog.jsonb_array_length(verify_objects) > 0
      then pg_catalog.jsonb_build_object('verifyObjects', verify_objects)
      else '{}'::jsonb
    end;
exception
  when unique_violation or exclusion_violation then
    if relation in ('public.clearance_roster_identities'::pg_catalog.regclass, 'public.clearance_roster_memberships'::pg_catalog.regclass) then
      raise exception 'Student identity % conflicts with the live roster. Review the roster, then restore.',
        entry -> 'row' ->> 'student_id' using errcode = 'PT409';
    end if;
    conflict_name := coalesce(entry -> 'row' ->> 'slug', entry -> 'row' ->> 'receipt',
      entry -> 'row' ->> 'reference', entry -> 'row' ->> 'code', item.label);
    raise exception 'A % named % now exists. Rename or delete it, then restore.',
      pg_catalog.replace(item.kind, '_', ' '), conflict_name using errcode = 'PT409';
  when foreign_key_violation then
    raise exception 'Restore % first.', coalesce(item.term_label, 'the parent item') using errcode = 'PT409';
end;
$$;

create function public.admin_trash_prepare_empty(
  p_actor text, p_limit integer default 200
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_clean text := nullif(pg_catalog.btrim(p_actor), '');
  batch_limit integer := greatest(1, least(coalesce(p_limit, 200), 200));
  cutoff timestamptz;
  confirmed_items jsonb;
  item_ids jsonb;
  item_count integer;
  total_eligible integer;
  confirmation_id uuid;
  confirmation_expires timestamptz;
begin
  if actor_clean is null then
    raise exception 'An administrator is required.' using errcode = 'PT422';
  end if;

  cutoff := pg_catalog.clock_timestamp();

  delete from public.admin_trash_empty_confirmations
  where expires_at <= cutoff - interval '1 day';

  with eligible as (
    select id, row_revision, deleted_at,
      pg_catalog.row_number() over (order by deleted_at desc, id desc) as rn,
      pg_catalog.count(*) over () as total_count
    from public.admin_trash
    where status = 'trashed' and expires_at > cutoff
  ), batch as (
    select id, row_revision, deleted_at, total_count
    from eligible
    where rn <= batch_limit
  )
  select
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', id, 'revision', row_revision)
        order by deleted_at desc, id desc
      ),
      '[]'::jsonb
    ),
    coalesce(pg_catalog.jsonb_agg(id order by deleted_at desc, id desc), '[]'::jsonb),
    pg_catalog.count(*)::integer,
    coalesce(pg_catalog.max(total_count)::integer, 0)
  into confirmed_items, item_ids, item_count, total_eligible
  from batch;

  if item_count = 0 then
    return pg_catalog.jsonb_build_object(
      'confirmationId', null,
      'itemIds', '[]'::jsonb,
      'itemCount', 0,
      'totalEligible', 0,
      'hasMore', false,
      'expiresAt', null
    );
  end if;

  insert into public.admin_trash_empty_confirmations
    (actor, items, item_count, total_eligible, created_at, expires_at)
  values
    (actor_clean, confirmed_items, item_count, total_eligible, cutoff, cutoff + interval '15 minutes')
  returning id, expires_at into confirmation_id, confirmation_expires;

  return pg_catalog.jsonb_build_object(
    'confirmationId', confirmation_id,
    'itemIds', item_ids,
    'itemCount', item_count,
    'totalEligible', total_eligible,
    'hasMore', total_eligible > item_count,
    'expiresAt', confirmation_expires
  );
end;
$$;

-- Staged zero-downtime compatibility window: keep (uuid, boolean) signature so
-- already-deployed single-item and cron callers (p_all = false) keep working
-- while old unconfirmed bulk Empty Trash callers (p_all = true) fail closed.
create or replace function public.admin_trash_purge(
  p_id uuid default null,
  p_all boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz;
  candidate_ids uuid[];
  ready_ids uuid[];
  retained_map jsonb := '{}'::jsonb;
  purged_rows jsonb := '[]'::jsonb;
begin
  if coalesce(p_all, false) then
    raise exception 'Unconfirmed bulk Empty Trash is no longer supported. Review Trash and confirm the exact batch.'
      using errcode = 'PT409';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));
  cutoff := pg_catalog.clock_timestamp();
  delete from public.admin_trash where (status = 'purged' and purged_at <= cutoff - interval '30 days')
    or (status = 'restored' and restored_at <= cutoff - interval '30 days'
      and not objects @> '[{"state":"return_pending"}]');
  delete from public.admin_trash_empty_confirmations
  where expires_at <= cutoff - interval '1 day';

  if p_id is not null and exists (
    select 1 from public.admin_trash
    where id = p_id and status in ('trashed', 'purging') and storage_lease_until > cutoff
  ) then
    raise exception 'Files are still being processed. Try deleting from Trash again in a moment.' using errcode = 'PT409';
  end if;

  select coalesce(pg_catalog.array_agg(id order by id), array[]::uuid[])
  into candidate_ids
  from (
    select id
    from public.admin_trash
    where status in ('trashed', 'purging')
      and (storage_lease_until is null or storage_lease_until <= cutoff)
      and (id = p_id or (p_id is null and (status = 'purging' or expires_at <= cutoff)))
    order by id
    for update
  ) locked;

  if pg_catalog.cardinality(candidate_ids) = 0 then
    return pg_catalog.jsonb_build_object('purged', '[]'::jsonb);
  end if;

  cutoff := pg_catalog.clock_timestamp();

  select
    coalesce(pg_catalog.jsonb_object_agg(r.trash_id::text, r.kept_paths), '{}'::jsonb),
    coalesce(pg_catalog.array_agg(r.trash_id order by r.trash_id) filter (where not r.deferred), array[]::uuid[])
  into retained_map, ready_ids
  from admin_trash_private.retain_shared_objects(candidate_ids, cutoff, p_id is not null) r;

  if pg_catalog.cardinality(ready_ids) = 0 then
    return pg_catalog.jsonb_build_object('purged', '[]'::jsonb);
  end if;

  update public.admin_trash
  set status = 'purging'
  where id = any(ready_ids) and status <> 'purging';

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'trashId', item.id,
        'trashPaths', deletable.paths,
        'keptPaths', kept.paths
      )
      order by item.id
    ),
    '[]'::jsonb
  )
  into purged_rows
  from public.admin_trash item
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(elem ->> 'trash_path' order by elem ->> 'trash_path'), '[]'::jsonb) as paths
    from pg_catalog.jsonb_array_elements(item.objects) elem
    where not admin_trash_private.live_object(elem, item.storage_origin)
  ) deletable
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(distinct kp order by kp), '[]'::jsonb) as paths
    from (
      select elem ->> 'trash_path' as kp
      from pg_catalog.jsonb_array_elements(item.objects) elem
      where admin_trash_private.live_object(elem, item.storage_origin)
      union
      select transferred_path as kp
      from pg_catalog.jsonb_array_elements_text(coalesce(retained_map -> item.id::text, '[]'::jsonb)) transferred_path
    ) all_kept
  ) kept
  where item.id = any(ready_ids);

  return pg_catalog.jsonb_build_object('purged', purged_rows);
end;
$$;

create function public.admin_trash_empty_confirmed(
  p_confirmation_id uuid, p_actor text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_clean text := nullif(pg_catalog.btrim(p_actor), '');
  cutoff timestamptz;
  confirmation public.admin_trash_empty_confirmations%rowtype;
  confirmed_ids uuid[];
  confirmed_ids_jsonb jsonb;
  still_purging_ids uuid[];
  matched_count integer;
  retained_map jsonb := '{}'::jsonb;
  purged_rows jsonb := '[]'::jsonb;
  all_kept_paths jsonb := '[]'::jsonb;
begin
  if p_confirmation_id is null or actor_clean is null then
    raise exception 'A confirmation and administrator are required.' using errcode = 'PT422';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));

  select * into confirmation
  from public.admin_trash_empty_confirmations
  where id = p_confirmation_id
  for update;
  if not found then
    raise exception 'This Empty Trash confirmation was not found.' using errcode = 'PT404';
  end if;

  if confirmation.actor is distinct from actor_clean then
    raise exception 'This Trash confirmation belongs to another administrator. Open Empty Trash again.'
      using errcode = 'PT409';
  end if;

  if confirmation.status = 'committed' then
    select coalesce(pg_catalog.array_agg(value::uuid), array[]::uuid[])
    into confirmed_ids
    from pg_catalog.jsonb_array_elements_text(coalesce(confirmation.receipt -> 'purgedIds', '[]'::jsonb)) value;

    select coalesce(pg_catalog.array_agg(id order by id), array[]::uuid[])
    into still_purging_ids
    from (
      select id
      from public.admin_trash
      where id = any(confirmed_ids) and status = 'purging'
      order by id
      for update
    ) locked_purging;

    cutoff := pg_catalog.clock_timestamp();

    if exists (
      select 1 from public.admin_trash
      where id = any(still_purging_ids) and storage_lease_until > cutoff
    ) then
      raise exception 'Files are still being processed. Try again in a moment.'
        using errcode = 'PT409';
    end if;

    if pg_catalog.cardinality(still_purging_ids) > 0 then
      select coalesce(pg_catalog.jsonb_object_agg(r.trash_id::text, r.kept_paths), '{}'::jsonb)
      into retained_map
      from admin_trash_private.retain_shared_objects(still_purging_ids, cutoff, true) r;

      select coalesce(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'trashId', item.id,
            'trashPaths', deletable.paths,
            'keptPaths', kept.paths
          )
          order by item.id
        ),
        '[]'::jsonb
      )
      into purged_rows
      from public.admin_trash item
      cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(elem ->> 'trash_path' order by elem ->> 'trash_path'), '[]'::jsonb) as paths
        from pg_catalog.jsonb_array_elements(item.objects) elem
        where not admin_trash_private.live_object(elem, item.storage_origin)
      ) deletable
      cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(distinct kp order by kp), '[]'::jsonb) as paths
        from (
          select elem ->> 'trash_path' as kp
          from pg_catalog.jsonb_array_elements(item.objects) elem
          where admin_trash_private.live_object(elem, item.storage_origin)
          union
          select transferred_path as kp
          from pg_catalog.jsonb_array_elements_text(coalesce(retained_map -> item.id::text, '[]'::jsonb)) transferred_path
        ) all_kept
      ) kept
      where item.id = any(still_purging_ids);

      select coalesce(pg_catalog.jsonb_agg(distinct kp order by kp), '[]'::jsonb)
      into all_kept_paths
      from (
        select value as kp
        from pg_catalog.jsonb_array_elements_text(coalesce(confirmation.receipt -> 'keptPaths', '[]'::jsonb)) value
        union
        select p as kp
        from pg_catalog.jsonb_array_elements(purged_rows) row_entry
        cross join lateral pg_catalog.jsonb_array_elements_text(row_entry -> 'keptPaths') p
      ) merged_kept;

      if all_kept_paths is distinct from coalesce(confirmation.receipt -> 'keptPaths', '[]'::jsonb) then
        update public.admin_trash_empty_confirmations
        set receipt = pg_catalog.jsonb_set(confirmation.receipt, '{keptPaths}', all_kept_paths)
        where id = p_confirmation_id;
      end if;
    else
      purged_rows := '[]'::jsonb;
      all_kept_paths := coalesce(confirmation.receipt -> 'keptPaths', '[]'::jsonb);
    end if;

    return pg_catalog.jsonb_build_object(
      'alreadyCommitted', true,
      'confirmationId', p_confirmation_id,
      'purgedIds', coalesce(confirmation.receipt -> 'purgedIds', '[]'::jsonb),
      'keptPaths', all_kept_paths,
      'purged', purged_rows
    );
  end if;

  select
    coalesce(pg_catalog.array_agg((entry ->> 'id')::uuid order by position), array[]::uuid[]),
    coalesce(pg_catalog.jsonb_agg(entry -> 'id' order by position), '[]'::jsonb)
  into confirmed_ids, confirmed_ids_jsonb
  from pg_catalog.jsonb_array_elements(confirmation.items) with ordinality as elem(entry, position);

  if pg_catalog.cardinality(confirmed_ids) = 0 then
    raise exception 'Trash changed since you opened Empty Trash. Review the updated list and confirm again.'
      using errcode = 'PT409';
  end if;

  perform 1
  from public.admin_trash
  where id = any(confirmed_ids)
  order by id
  for update;

  -- Sample wall-clock time strictly after acquiring advisory, confirmation, and row locks,
  -- immediately before expiry validation and the first irreversible transition.
  cutoff := pg_catalog.clock_timestamp();

  if confirmation.expires_at <= cutoff then
    raise exception 'This Empty Trash confirmation expired. Review Trash and confirm again.'
      using errcode = 'PT409';
  end if;

  if exists (
    select 1 from public.admin_trash
    where id = any(confirmed_ids) and status = 'trashed' and storage_lease_until > cutoff
  ) then
    raise exception 'Files are still being processed. Try emptying Trash again in a moment.'
      using errcode = 'PT409';
  end if;

  select pg_catalog.count(*)::integer into matched_count
  from pg_catalog.jsonb_array_elements(confirmation.items) entry
  join public.admin_trash item
    on item.id = (entry ->> 'id')::uuid
   and item.status = 'trashed'
   and item.row_revision = (entry ->> 'revision')::bigint;

  if matched_count <> pg_catalog.cardinality(confirmed_ids) then
    raise exception 'Trash changed since you opened Empty Trash. Review the updated list and confirm again.'
      using errcode = 'PT409';
  end if;

  select coalesce(pg_catalog.jsonb_object_agg(r.trash_id::text, r.kept_paths), '{}'::jsonb)
  into retained_map
  from admin_trash_private.retain_shared_objects(confirmed_ids, cutoff, true) r;

  update public.admin_trash
  set status = 'purging'
  where id = any(confirmed_ids);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'trashId', item.id,
        'trashPaths', deletable.paths,
        'keptPaths', kept.paths
      )
      order by item.id
    ),
    '[]'::jsonb
  )
  into purged_rows
  from public.admin_trash item
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(elem ->> 'trash_path' order by elem ->> 'trash_path'), '[]'::jsonb) as paths
    from pg_catalog.jsonb_array_elements(item.objects) elem
    where not admin_trash_private.live_object(elem, item.storage_origin)
  ) deletable
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(distinct kp order by kp), '[]'::jsonb) as paths
    from (
      select elem ->> 'trash_path' as kp
      from pg_catalog.jsonb_array_elements(item.objects) elem
      where admin_trash_private.live_object(elem, item.storage_origin)
      union
      select transferred_path as kp
      from pg_catalog.jsonb_array_elements_text(coalesce(retained_map -> item.id::text, '[]'::jsonb)) transferred_path
    ) all_kept
  ) kept
  where item.id = any(confirmed_ids);

  select coalesce(pg_catalog.jsonb_agg(distinct p order by p), '[]'::jsonb)
  into all_kept_paths
  from pg_catalog.jsonb_array_elements(purged_rows) row_entry
  cross join lateral pg_catalog.jsonb_array_elements_text(row_entry -> 'keptPaths') p;

  update public.admin_trash_empty_confirmations
  set status = 'committed',
    committed_at = cutoff,
    receipt = pg_catalog.jsonb_build_object(
      'purgedIds', confirmed_ids_jsonb,
      'keptPaths', all_kept_paths
    )
  where id = p_confirmation_id;

  return pg_catalog.jsonb_build_object(
    'alreadyCommitted', false,
    'confirmationId', p_confirmation_id,
    'purgedIds', confirmed_ids_jsonb,
    'keptPaths', all_kept_paths,
    'purged', purged_rows
  );
end;
$$;

create or replace function public.admin_trash_claim_storage(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz;
  item public.admin_trash%rowtype;
  transferred_paths jsonb := '[]'::jsonb;
  is_deferred boolean := false;
  claim_objects jsonb;
  kept_paths jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));
  cutoff := pg_catalog.clock_timestamp();
  select * into item
  from public.admin_trash
  where id = p_id and status = p_status and status in ('trashed', 'restored', 'purging')
    and (storage_lease_until is null or storage_lease_until <= cutoff)
  for update;
  if not found then return null; end if;
  cutoff := pg_catalog.clock_timestamp();

  if item.status = 'purging' then
    select coalesce(r.kept_paths, '[]'::jsonb), coalesce(r.deferred, false)
    into transferred_paths, is_deferred
    from admin_trash_private.retain_shared_objects(array[p_id], cutoff, false) r;
    if is_deferred then
      return null;
    end if;
  end if;

  update public.admin_trash
    set storage_lease = pg_catalog.gen_random_uuid(),
      storage_lease_until = cutoff + interval '2 minutes'
  where id = p_id
  returning * into item;

  select coalesce(
    pg_catalog.jsonb_agg(elem) filter (
      where not (item.status <> 'restored' and admin_trash_private.live_object(elem, item.storage_origin))
    ),
    '[]'::jsonb
  )
  into claim_objects
  from pg_catalog.jsonb_array_elements(item.objects) elem;

  select coalesce(pg_catalog.jsonb_agg(distinct kp order by kp), '[]'::jsonb)
  into kept_paths
  from (
    select elem ->> 'trash_path' as kp
    from pg_catalog.jsonb_array_elements(item.objects) elem
    where item.status <> 'restored'
      and admin_trash_private.live_object(elem, item.storage_origin)
    union
    select p as kp
    from pg_catalog.jsonb_array_elements_text(transferred_paths) p
  ) all_kept;

  return pg_catalog.jsonb_build_object(
    'lease', item.storage_lease,
    'objects', claim_objects,
    'kind', item.kind,
    'keptPaths', kept_paths
  );
end;
$$;

revoke all on all functions in schema admin_trash_private from public, anon, authenticated, service_role;

revoke all on function
  public.admin_trash_prepare_empty(text, integer),
  public.admin_trash_empty_confirmed(uuid, text),
  public.admin_trash_purge(uuid, boolean),
  public.admin_trash_restore(uuid, text),
  public.admin_trash_claim_storage(uuid, text)
  from public, anon, authenticated, service_role;

grant execute on function
  public.admin_trash_prepare_empty(text, integer),
  public.admin_trash_empty_confirmed(uuid, text),
  public.admin_trash_purge(uuid, boolean),
  public.admin_trash_restore(uuid, text),
  public.admin_trash_claim_storage(uuid, text)
  to service_role;

notify pgrst, 'reload schema';

commit;
