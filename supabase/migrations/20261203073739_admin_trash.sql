begin;

create table public.admin_trash (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  kind text not null check (kind in (
    'project', 'event', 'expense', 'record', 'meeting', 'officer', 'message', 'term',
    'payable', 'payment_submission', 'attendance_event', 'attendance_excuse',
    'uploaded_document', 'legacy_document'
  )),
  root_id text not null,
  label text not null,
  term_id text,
  term_label text,
  actor text not null,
  reason text not null,
  deleted_at timestamptz not null default pg_catalog.clock_timestamp(),
  expires_at timestamptz not null,
  status text not null default 'trashed'
    check (status in ('trashed', 'restoring', 'restored', 'purging', 'purged')),
  snapshot jsonb,
  survivors jsonb,
  audit_rows jsonb,
  objects jsonb not null default '[]',
  storage_origin text,
  restore_skipped_links jsonb not null default '[]',
  restored_at timestamptz,
  restored_by text,
  purged_at timestamptz,
  storage_lease uuid,
  storage_lease_until timestamptz
);

create index admin_trash_expiry_idx on public.admin_trash (status, expires_at);
create index admin_trash_kind_idx on public.admin_trash (kind, deleted_at desc);
alter table public.admin_trash enable row level security;
revoke all on public.admin_trash from public, anon, authenticated, service_role;

insert into storage.buckets (id, name, public)
values ('trash', 'trash', false)
on conflict (id) do update set public = false, file_size_limit = null, allowed_mime_types = null;

create schema admin_trash_private;
revoke all on schema admin_trash_private from public, anon, authenticated, service_role;

-- Journal rows exist only inside the deleting transaction and are folded once.
create table admin_trash_private.capture (
  trash_id uuid not null references public.admin_trash(id) on delete cascade,
  relation pg_catalog.regclass not null,
  row_key jsonb not null,
  before_row jsonb,
  after_row jsonb,
  delete_order bigint,
  primary key (trash_id, relation, row_key)
);

create sequence admin_trash_private.delete_order;
revoke all on all tables in schema admin_trash_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema admin_trash_private from public, anon, authenticated, service_role;

create function admin_trash_private.key_for(p_relation pg_catalog.regclass, p_row jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_object_agg(attribute.attname, p_row -> attribute.attname)
    from pg_catalog.pg_index idx
    join pg_catalog.pg_attribute attribute on attribute.attrelid = idx.indrelid
      and attribute.attnum = any(idx.indkey)
    where idx.indrelid = p_relation and idx.indisprimary
$$;

create function admin_trash_private.capture_deleted(p_id uuid, p_relation pg_catalog.regclass, p_row jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  key jsonb := admin_trash_private.key_for(p_relation, p_row);
  child_fk record;
  child_row jsonb;
begin
  insert into admin_trash_private.capture (trash_id, relation, row_key, before_row)
    values (p_id, p_relation, key, p_row) on conflict do nothing;
  if exists (select 1 from admin_trash_private.capture
    where trash_id = p_id and relation = p_relation and row_key = key and delete_order is not null)
  then
    return;
  end if;

  for child_fk in
    select fk.conrelid::pg_catalog.regclass as relation,
      pg_catalog.string_agg(pg_catalog.format('child.%I = parent.%I', local_col.attname, parent_col.attname), ' and ') as match
    from pg_catalog.pg_constraint fk
    cross join lateral rows from (pg_catalog.unnest(fk.conkey), pg_catalog.unnest(fk.confkey)) as pair(local_num, parent_num)
    join pg_catalog.pg_attribute local_col on local_col.attrelid = fk.conrelid and local_col.attnum = pair.local_num
    join pg_catalog.pg_attribute parent_col on parent_col.attrelid = fk.confrelid and parent_col.attnum = pair.parent_num
    where fk.confrelid = p_relation and fk.contype = 'f' and fk.confdeltype = 'c'
    group by fk.oid, fk.conrelid order by fk.oid
  loop
    for child_row in execute pg_catalog.format(
      'select pg_catalog.to_jsonb(child) from %s child, pg_catalog.jsonb_populate_record(null::%s, $1) parent where %s for update of child',
      child_fk.relation, p_relation, child_fk.match
    ) using p_row loop
      perform admin_trash_private.capture_deleted(p_id, child_fk.relation, child_row);
    end loop;
  end loop;

  update admin_trash_private.capture set after_row = null,
    delete_order = pg_catalog.nextval('admin_trash_private.delete_order')
    where trash_id = p_id and relation = p_relation and row_key = key;
end;
$$;

create function admin_trash_private.capture_mutation() returns trigger
language plpgsql set search_path = '' as $$
declare
  capture_id text := nullif(pg_catalog.current_setting('fte.trash_capture', true), '');
  old_row jsonb;
  new_row jsonb;
begin
  if capture_id is null or current_user <> (
    select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_hard_delete(text,text,text,timestamptz,text,text)'::pg_catalog.regprocedure
  ) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_when = 'BEFORE' then
    perform admin_trash_private.capture_deleted(capture_id::uuid, tg_relid::pg_catalog.regclass, pg_catalog.to_jsonb(old));
    return old;
  end if;

  old_row := case when tg_op <> 'INSERT' then pg_catalog.to_jsonb(old) end;
  new_row := case when tg_op <> 'DELETE' then pg_catalog.to_jsonb(new) end;
  insert into admin_trash_private.capture (trash_id, relation, row_key, before_row, after_row)
    values (capture_id::uuid, tg_relid::pg_catalog.regclass,
      admin_trash_private.key_for(tg_relid::pg_catalog.regclass, coalesce(old_row, new_row)), old_row, new_row)
    on conflict (trash_id, relation, row_key) do update set after_row = excluded.after_row;
  return null;
end;
$$;

do $$
declare
  target text;
begin
  foreach target in array array[
    'academic_terms', 'projects', 'events', 'expenses', 'official_records', 'meetings', 'officers',
    'messages', 'event_images', 'finance_documents', 'reports', 'council_document_attachments',
    'council_payment_audit', 'council_payment_email_deliveries', 'council_payment_submissions',
    'council_payment_collection_records', 'council_payables', 'council_payment_proof_observations',
    'event_attendance_audit', 'event_attendance_excuses', 'event_attendance_attempts',
    'event_attendance_records', 'event_attendance_prepared_devices',
    'event_attendance_registration_limits', 'event_attendance_registrations', 'event_attendance_events',
    'clearance_request_resolutions', 'clearance_request_fences', 'clearance_case_audit', 'clearance_cases',
    'clearance_template_versions', 'clearance_configuration_history', 'clearance_configuration_heads',
    'clearance_initialization_receipts', 'clearance_office_audit', 'clearance_office_requests',
    'clearance_office_precancellations', 'clearance_office_management_grants',
    'clearance_payment_policy_approvals', 'clearance_term_policies', 'clearance_roster_import_audit',
    'clearance_roster_import_receipts', 'clearance_roster_plan_audit', 'clearance_roster_plans',
    'clearance_roster_recovery_journal', 'clearance_roster_memberships', 'clearance_roster_import_grants',
    'clearance_access_grants', 'clearance_roster_identities', 'admin_deletion_approvals'
  ] loop
    execute pg_catalog.format('create trigger admin_trash_capture_delete before delete on public.%I
      for each row execute function admin_trash_private.capture_mutation()', target);
  end loop;
  foreach target in array array[
    'projects', 'events', 'admin_accounts', 'event_attendance_events', 'council_payables',
    'clearance_roster_revision', 'council_document_attachments', 'finance_documents'
  ] loop
    execute pg_catalog.format('create trigger admin_trash_capture_update after update on public.%I
      for each row execute function admin_trash_private.capture_mutation()', target);
  end loop;
  create trigger admin_trash_capture_history after insert or update or delete on public.admin_audit_log
    for each row execute function admin_trash_private.capture_mutation();
end;
$$;

create function admin_trash_private.start_capture(
  p_kind text, p_root text, p_label text, p_term text, p_actor text, p_reason text
) returns uuid language plpgsql set search_path = '' as $$
declare
  trash_id uuid;
  term_name text;
  deleted timestamptz := pg_catalog.clock_timestamp();
begin
  select coalesce(nullif(label, ''), 'AY ' || pg_catalog.replace(academic_year, '-', '–') || ' · ' || name)
    into term_name from public.academic_terms where id = p_term;
  insert into public.admin_trash (kind, root_id, label, term_id, term_label, actor, reason, deleted_at, expires_at)
    values (p_kind, p_root, p_label, p_term, term_name, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason),
      deleted, deleted + interval '168 hours')
    returning id into trash_id;
  perform pg_catalog.set_config('fte.trash_capture', trash_id::text, true);
  return trash_id;
end;
$$;

create function admin_trash_private.finish_capture(p_id uuid, p_kind text, p_paths jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  media_origin text := pg_catalog.rtrim(coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb
    ->> 'x-admin-storage-origin', ''), '/');
  media_prefix text;
  uuid_path constant text := '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}';
begin
  if media_origin ~ '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' then
    media_prefix := media_origin || '/storage/v1/object/public/admin-public-media/';
  elsif exists (
    select 1 from pg_catalog.jsonb_array_elements_text(p_paths) reference
    where reference ~ ('^https?://[^/]+/storage/v1/object/public/admin-public-media/(events|payments)/'
      || uuid_path || '\.(jpg|png|webp)$')
  ) then
    raise exception 'Storage origin is missing or invalid. The item was not deleted.' using errcode = 'PT422';
  end if;

  update public.admin_trash item set storage_origin = case when media_prefix is not null then media_origin end,
    snapshot = pg_catalog.jsonb_build_object('schema', 1, 'rows', (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', relation.relname, 'row', entry.before_row)
        order by entry.delete_order), '[]')
      from admin_trash_private.capture entry join pg_catalog.pg_class relation on relation.oid = entry.relation
      where entry.trash_id = p_id and entry.delete_order is not null
        and relation.relname not in ('council_payment_audit', 'event_attendance_audit')
    )),
    survivors = (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', relation.relname, 'key', entry.row_key,
        'before', changed.before_values, 'after', changed.after_values)
        order by relation.relname, entry.row_key), '[]')
      from admin_trash_private.capture entry join pg_catalog.pg_class relation on relation.oid = entry.relation
      cross join lateral (
        select pg_catalog.jsonb_object_agg(field.key, field.value) as before_values,
          pg_catalog.jsonb_object_agg(field.key, entry.after_row -> field.key) as after_values
        from pg_catalog.jsonb_each(entry.before_row) field
        where field.key not in ('version', 'updated_at')
          and field.value is distinct from entry.after_row -> field.key
      ) changed
      where entry.trash_id = p_id and entry.delete_order is null and entry.after_row is not null
        and relation.relname <> 'admin_audit_log' and changed.before_values is not null
    ),
    audit_rows = (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', relation.relname, 'key', entry.row_key,
        'row', entry.before_row, 'after', entry.after_row) order by relation.relname, entry.row_key), '[]')
      from admin_trash_private.capture entry join pg_catalog.pg_class relation on relation.oid = entry.relation
      where entry.trash_id = p_id and relation.relname in
        ('admin_audit_log', 'council_payment_audit', 'event_attendance_audit')
        and entry.before_row is distinct from entry.after_row
    ),
    objects = (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('bucket', object.bucket, 'path', object.path,
        'trash_path', p_id::text || '/' || object.bucket || '/' || object.path, 'state', 'pending')
        order by object.bucket, object.path), '[]')
      from (
        select distinct parts[1] as bucket, parts[2] as path
        from pg_catalog.jsonb_array_elements_text(p_paths) raw(reference)
        cross join lateral (select case
          when p_kind in ('project', 'event', 'expense', 'record', 'meeting', 'officer', 'message', 'term')
            and raw.reference ~ ('^officer-portraits/[A-Za-z0-9_-]+/' || uuid_path || '\.(jpg|jpeg|png|webp)$')
            then array['officer-portraits', pg_catalog.substr(raw.reference, pg_catalog.length('officer-portraits/') + 1)]
          when p_kind not in ('payable', 'payment_submission', 'attendance_event', 'attendance_excuse')
            and raw.reference ~ ('^council-documents/' || uuid_path || '\.(pdf|jpg|png|webp)$')
            then array['council-documents', pg_catalog.substr(raw.reference, pg_catalog.length('council-documents/') + 1)]
          when p_kind in ('payable', 'payment_submission', 'term')
            and raw.reference ~ ('^council-payment-proofs/' || uuid_path || '/' || uuid_path || '\.(pdf|jpg|png|webp)$')
            then array['council-payment-proofs', pg_catalog.substr(raw.reference, pg_catalog.length('council-payment-proofs/') + 1)]
          when p_kind in ('attendance_event', 'attendance_excuse', 'term')
            and raw.reference ~ ('^event-attendance-excuses/' || uuid_path || '/' || uuid_path || '$')
            then array['event-attendance-excuses', pg_catalog.substr(raw.reference, pg_catalog.length('event-attendance-excuses/') + 1)]
          when pg_catalog.starts_with(raw.reference, media_prefix)
            and pg_catalog.substr(raw.reference, pg_catalog.length(media_prefix) + 1) ~ (
              case p_kind when 'payable' then '^payments/'
                when 'term' then '^(events|payments)/'
                when 'payment_submission' then '^$'
                when 'attendance_event' then '^$'
                when 'attendance_excuse' then '^$'
                else '^events/' end || uuid_path || '\.(jpg|png|webp)$')
            then array['admin-public-media', pg_catalog.substr(raw.reference, pg_catalog.length(media_prefix) + 1)]
          end as parts) normalized
        where parts is not null
      ) object
    )
    where item.id = p_id;

  delete from admin_trash_private.capture where trash_id = p_id;
  perform pg_catalog.set_config('fte.trash_capture', '', true);
end;
$$;

create function admin_trash_private.restoring() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.admin_trash
    where id = nullif(pg_catalog.current_setting('fte.trash_restore', true), '')::uuid and status = 'restoring'
  )
$$;

create function admin_trash_private.restores_row(p_table text, p_key jsonb) returns boolean
language sql stable set search_path = '' as $$
  select p_key is not null and exists (
    select 1 from public.admin_trash item
    where item.id = nullif(pg_catalog.current_setting('fte.trash_restore', true), '')::uuid
      and item.status = 'restoring'
      and item.snapshot -> 'rows' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('table', p_table, 'row', p_key))
  )
$$;

create function admin_trash_private.restores_change(p_table text, p_row jsonb, p_audit boolean default false)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.admin_trash item
    cross join lateral pg_catalog.jsonb_array_elements(case when p_audit then item.audit_rows else item.survivors end) entry
    where item.id = nullif(pg_catalog.current_setting('fte.trash_restore', true), '')::uuid
      and item.status = 'restoring' and entry ->> 'table' = p_table
      and case when p_audit then entry -> 'after' = p_row
        else p_row @> (entry -> 'key') end
  )
$$;

create function admin_trash_private.row_matches(p_row jsonb, p_columns jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (select 1 from pg_catalog.jsonb_each(p_columns) field
    where p_row -> field.key is distinct from field.value)
$$;

create function admin_trash_private.captured_parents(p_rows jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_object_agg(parent_keys.signature, true), '{}')
  from (
    select pg_catalog.jsonb_build_array(fk.oid::text,
      pg_catalog.jsonb_agg(captured.entry -> 'row' -> col.attname order by key.position))::text as signature
    from pg_catalog.jsonb_array_elements(p_rows) with ordinality captured(entry, position)
    join pg_catalog.pg_class parent on parent.relname = captured.entry ->> 'table'
      and parent.relnamespace = 'public'::pg_catalog.regnamespace
    join pg_catalog.pg_constraint fk on fk.confrelid = parent.oid and fk.contype = 'f'
    cross join lateral pg_catalog.unnest(fk.confkey) with ordinality as key(attnum, position)
    join pg_catalog.pg_attribute col on col.attrelid = parent.oid and col.attnum = key.attnum
    group by fk.oid, captured.position
  ) parent_keys
$$;

create function admin_trash_private.preflight(
  p_item public.admin_trash, p_relation pg_catalog.regclass, p_row jsonb, p_parents jsonb
)
returns void language plpgsql set search_path = '' as $$
declare
  constraint_row record;
  found_match boolean;
  parent_label text;
  conflict_name text := coalesce(p_row ->> 'slug', p_row ->> 'receipt', p_row ->> 'reference',
    p_row ->> 'code', p_row ->> 'id', p_item.label);
  kind_label text := pg_catalog.replace(p_item.kind, '_', ' ');
begin
  for constraint_row in
    select fk.oid::text as constraint_id, parent.relname as parent_name,
      fk.confrelid::pg_catalog.regclass as parent_table,
      pg_catalog.array_agg(local_col.attname order by pair.position) as local_keys,
      pg_catalog.string_agg(pg_catalog.format('parent.%I = target.%I', parent_col.attname, local_col.attname), ' and ') as match
    from pg_catalog.pg_constraint fk
    join pg_catalog.pg_class parent on parent.oid = fk.confrelid
    cross join lateral rows from (pg_catalog.unnest(fk.conkey), pg_catalog.unnest(fk.confkey))
      with ordinality as pair(local_num, parent_num, position)
    join pg_catalog.pg_attribute local_col on local_col.attrelid = p_relation and local_col.attnum = pair.local_num
    join pg_catalog.pg_attribute parent_col on parent_col.attrelid = fk.confrelid and parent_col.attnum = pair.parent_num
    where fk.conrelid = p_relation and fk.contype = 'f'
    group by fk.oid, fk.confrelid, parent.relname
  loop
    if exists (select 1 from pg_catalog.unnest(constraint_row.local_keys) key where p_row ->> key is null) then
      continue;
    end if;

    if p_parents ? pg_catalog.jsonb_build_array(constraint_row.constraint_id, (
      select pg_catalog.jsonb_agg(p_row -> key.name order by key.position)
      from pg_catalog.unnest(constraint_row.local_keys) with ordinality key(name, position)
    ))::text then
      continue;
    end if;
    execute pg_catalog.format('select true from %s parent, pg_catalog.jsonb_populate_record(null::%s, $1) target
      where %s for key share of parent', constraint_row.parent_table, p_relation, constraint_row.match)
      into found_match using p_row;
    if found_match is not true then
      if constraint_row.parent_name = 'academic_terms' then
        parent_label := p_item.term_label;
      else
        select label into parent_label from public.admin_trash
          where root_id = p_row ->> (constraint_row.local_keys)[1]
            and status in ('trashed', 'purging', 'purged')
            and kind = case constraint_row.parent_name
              when 'projects' then 'project' when 'events' then 'event'
              when 'meetings' then 'meeting' when 'officers' then 'officer'
              when 'council_payables' then 'payable' when 'event_attendance_events' then 'attendance_event'
              when 'council_payment_submissions' then 'payment_submission' end
          order by deleted_at desc limit 1;
      end if;
      raise exception 'Restore % first.', coalesce(parent_label, 'the parent item') using errcode = 'PT409';
    end if;
  end loop;

  for constraint_row in
    select pg_catalog.string_agg(pg_catalog.format('live.%I = target.%I', col.attname, col.attname), ' and ') as match
    from pg_catalog.pg_index idx
    cross join lateral pg_catalog.unnest(idx.indkey) with ordinality as key(attnum, position)
    join pg_catalog.pg_attribute col on col.attrelid = p_relation and col.attnum = key.attnum
    where idx.indrelid = p_relation and idx.indisunique and idx.indisvalid
      and idx.indpred is null and idx.indexprs is null and key.position <= idx.indnkeyatts
    group by idx.indexrelid
  loop
    execute pg_catalog.format('select true from %s live, pg_catalog.jsonb_populate_record(null::%s, $1) target where %s limit 1',
      p_relation, p_relation, constraint_row.match) into found_match using p_row;
    if found_match then
      if p_relation in ('public.clearance_roster_identities'::pg_catalog.regclass, 'public.clearance_roster_memberships'::pg_catalog.regclass) then
        raise exception 'Student identity % conflicts with the live roster. Review the roster, then restore.',
          p_row ->> 'student_id' using errcode = 'PT409';
      end if;
      raise exception 'A % named % now exists. Rename or delete it, then restore.', kind_label, conflict_name
        using errcode = 'PT409';
    end if;
  end loop;
end;
$$;

create function admin_trash_private.insert_row(p_relation pg_catalog.regclass, p_row jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  columns text;
begin
  select pg_catalog.string_agg(pg_catalog.quote_ident(attname), ', ' order by attnum) into columns
    from pg_catalog.pg_attribute where attrelid = p_relation and attnum > 0 and not attisdropped
      and attgenerated = '' and p_row ? attname;
  execute pg_catalog.format('insert into %s (%s) overriding system value
    select %s from pg_catalog.jsonb_populate_record(null::%s, $1)', p_relation, columns, columns, p_relation)
    using p_row;
end;
$$;

create function admin_trash_private.object_reference(p_object jsonb, p_origin text) returns text
language sql immutable set search_path = '' as $$
  select case when p_object ->> 'bucket' = 'admin-public-media'
    then p_origin || '/storage/v1/object/public/admin-public-media/' || (p_object ->> 'path')
    else (p_object ->> 'bucket') || '/' || (p_object ->> 'path') end
$$;

create function admin_trash_private.row_media_refs(p_table text, p_row jsonb) returns setof text
language sql stable set search_path = '' as $$
  select reference from (
    select case p_table
      when 'events' then p_row ->> 'cover'
      when 'event_images' then p_row ->> 'src'
      when 'meetings' then p_row ->> 'minutes_file_path'
      when 'officers' then p_row ->> 'portrait_path'
      when 'expenses' then p_row ->> 'file_path'
      when 'official_records' then p_row ->> 'file_path'
      when 'finance_documents' then p_row ->> 'file_path'
      when 'reports' then p_row ->> 'file_path'
      when 'council_payment_submissions' then 'council-payment-proofs/' || (p_row -> 'data' ->> 'proofPath')
      when 'event_attendance_excuses' then 'event-attendance-excuses/' || (p_row -> 'data' -> 'attachment' ->> 'key')
    end as reference
    union all
    select photo #>> '{}' from pg_catalog.jsonb_path_query(p_row, '$.details.photos[*]') photo
      where p_table = 'projects' and pg_catalog.jsonb_typeof(photo) = 'string'
    union all
    select path #>> '{}' from pg_catalog.jsonb_path_query(p_row, '$.details.documents[*].filePath') path
      where p_table = 'projects' and pg_catalog.jsonb_typeof(path) = 'string'
    union all
    select 'council-documents/' || (p_row ->> 'id') || case coalesce(p_row ->> 'mime', p_row ->> 'format')
      when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg'
      when 'image/png' then '.png' when 'image/webp' then '.webp' end
      where p_table = 'council_document_attachments'
        or (p_table = 'finance_documents' and p_row ->> 'upload_bytes' is not null)
    union all
    select path from public.admin_payable_media_paths(p_row -> 'config') path where p_table = 'council_payables'
    union all
    select p_row -> 'data' -> 'method' ->> 'qrUrl' where p_table = 'council_payment_submissions'
  ) refs where reference is not null
$$;

create function admin_trash_private.live_object(p_object jsonb, p_origin text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.admin_hard_delete_media_refs ref
      where ref.path = admin_trash_private.object_reference(p_object, p_origin)
  ) or case p_object ->> 'bucket'
    when 'admin-public-media' then exists (
      select 1 from public.council_payables payable
      cross join lateral public.admin_payable_media_paths(payable.config) path
      where path = admin_trash_private.object_reference(p_object, p_origin)
    ) or exists (
      select 1 from public.council_payment_submissions
      where data -> 'method' ->> 'qrUrl' = admin_trash_private.object_reference(p_object, p_origin)
    )
    when 'council-payment-proofs' then exists (
      select 1 from public.council_payment_submissions where data ->> 'proofPath' = p_object ->> 'path'
    )
    when 'event-attendance-excuses' then exists (
      select 1 from public.event_attendance_excuses where data -> 'attachment' ->> 'key' = p_object ->> 'path'
    )
    else false end
$$;

create function admin_trash_private.reclaim_objects(p_id uuid, p_refs text[]) returns jsonb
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
        where admin_trash_private.object_reference(object, item.storage_origin) = any(p_refs)
      )
    order by id for update
  loop
    if donor.storage_lease_until > pg_catalog.clock_timestamp() then
      raise exception 'A shared file is still moving. Try restoring again in a moment.' using errcode = 'PT409';
    end if;
    if donor.status = 'purging' then continue; end if;
    transferred := transferred || (
      select coalesce(pg_catalog.jsonb_agg(object || pg_catalog.jsonb_build_object('source_trash_id', donor.id)), '[]')
      from pg_catalog.jsonb_array_elements(donor.objects) object
      where admin_trash_private.object_reference(object, donor.storage_origin) = any(p_refs)
    );
    update public.admin_trash set objects = (
      select coalesce(pg_catalog.jsonb_agg(object), '[]') from pg_catalog.jsonb_array_elements(donor.objects) object
      where (admin_trash_private.object_reference(object, donor.storage_origin) = any(p_refs)) is not true
    ) where id = donor.id;
  end loop;
  return transferred;
end;
$$;

create function public.admin_trash_restore(p_id uuid, p_actor text) returns jsonb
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
  restored_row jsonb;
  return_objects jsonb;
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
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_set(object, '{state}', '"return_pending"')), '[]') into return_objects
    from pg_catalog.jsonb_array_elements(item.objects || admin_trash_private.reclaim_objects(p_id, restored_refs)) object;
  update public.admin_trash set status = 'restored', restored_at = pg_catalog.clock_timestamp(),
    restored_by = pg_catalog.btrim(p_actor), snapshot = null, survivors = null, audit_rows = null,
    restore_skipped_links = skipped, objects = return_objects where id = p_id;
  perform pg_catalog.set_config('fte.trash_restore', '', true);
  return pg_catalog.jsonb_build_object('trashId', p_id, 'kind', item.kind, 'objects', return_objects, 'skippedLinks', skipped);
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

create function public.admin_trash_purge(p_id uuid default null, p_all boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz := pg_catalog.clock_timestamp();
  result jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));
  delete from public.admin_trash where (status = 'purged' and purged_at <= cutoff - interval '30 days')
    or (status = 'restored' and restored_at <= cutoff - interval '30 days'
      and not objects @> '[{"state":"return_pending"}]');
  if exists (
    select 1 from public.admin_trash
    where status in ('trashed', 'purging') and storage_lease_until > cutoff and (id = p_id or p_all)
  ) then
    raise exception 'Files are still being processed. Try deleting from Trash again in a moment.' using errcode = 'PT409';
  end if;
  with selected as (
    select id
    from public.admin_trash
    where status in ('trashed', 'purging')
      and (storage_lease_until is null or storage_lease_until <= cutoff)
      and (id = p_id or (p_id is null and (p_all or status = 'purging' or expires_at <= cutoff)))
    order by id for update
  ), purging as (
    update public.admin_trash item set status = 'purging'
    from selected where item.id = selected.id
    returning item.id, item.objects, item.storage_origin
  )
  select pg_catalog.jsonb_build_object('purged', coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'trashId', purging.id,
    'trashPaths', paths.deletable,
    'keptPaths', paths.kept
  ) order by purging.id), '[]'))
  into result from purging
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(path order by path) filter (where not in_use), '[]') as deletable,
      coalesce(pg_catalog.jsonb_agg(path order by path) filter (where in_use), '[]') as kept
    from (
      select object ->> 'trash_path' as path,
        admin_trash_private.live_object(object, purging.storage_origin) as in_use
      from pg_catalog.jsonb_array_elements(purging.objects) object
    ) manifest
  ) paths;
  return result;
end;
$$;

create function public.admin_trash_mark_purged(p_ids uuid[]) returns jsonb
language sql security definer set search_path = '' as $$
  with purged as (
    update public.admin_trash set status = 'purged', purged_at = pg_catalog.clock_timestamp(),
      snapshot = null, survivors = null, audit_rows = null
    where status = 'purging' and id = any(p_ids)
    returning id
  )
  select pg_catalog.jsonb_build_object('purgedIds', coalesce(pg_catalog.jsonb_agg(id order by id), '[]')) from purged
$$;

create function public.admin_trash_object_state(
  p_id uuid, p_states jsonb, p_lease uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item public.admin_trash%rowtype;
begin
  if pg_catalog.jsonb_typeof(p_states) is distinct from 'array' then
    raise exception 'Provide an array of object states.' using errcode = 'PT422';
  end if;
  select * into item from public.admin_trash where id = p_id for update;
  if not found then
    raise exception 'This trash item was not found.' using errcode = 'PT404';
  end if;
  if item.status = 'purged' then
    return pg_catalog.jsonb_build_object('trashId', p_id, 'objects', item.objects);
  end if;
  if (p_lease is not null and p_lease is distinct from item.storage_lease)
    or (p_lease is null and item.storage_lease_until > pg_catalog.clock_timestamp()) then
    raise exception 'Storage processing is already in progress.' using errcode = 'PT409';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_states) state
    where state ->> 'state' is null or state ->> 'state' not in ('pending', 'moved', 'missing', 'returned')
      or (item.status = 'restored' and state ->> 'state' not in ('missing', 'returned'))
      or (item.status <> 'restored' and state ->> 'state' = 'returned')
      or not exists (select 1 from pg_catalog.jsonb_array_elements(item.objects) object
        where object ->> 'trash_path' = state ->> 'trash_path')
  ) or exists (
    select 1 from pg_catalog.jsonb_array_elements(p_states) state group by state ->> 'trash_path' having pg_catalog.count(*) > 1
  ) then
    raise exception 'Object states must match paths in this trash item.' using errcode = 'PT422';
  end if;
  update public.admin_trash set objects = (
    select coalesce(pg_catalog.jsonb_agg(
      case when state.value is null or state.value ->> 'state' = 'pending' then object.value
        else pg_catalog.jsonb_set(object.value, '{state}', state.value -> 'state') end order by object.position
    ), '[]')
    from pg_catalog.jsonb_array_elements(item.objects) with ordinality object(value, position)
    left join pg_catalog.jsonb_array_elements(p_states) state(value)
      on state.value ->> 'trash_path' = object.value ->> 'trash_path'
  ), storage_lease = null, storage_lease_until = null where id = p_id returning * into item;
  return pg_catalog.jsonb_build_object('trashId', p_id, 'objects', item.objects);
end;
$$;

create function public.admin_trash_claim_storage(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item public.admin_trash%rowtype;
  claim_objects jsonb;
  kept_paths jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:trash-files', 0));
  update public.admin_trash
    set storage_lease = pg_catalog.gen_random_uuid(), storage_lease_until = pg_catalog.clock_timestamp() + interval '2 minutes'
  where id = p_id and status = p_status and status in ('trashed', 'restored', 'purging')
    and (storage_lease_until is null or storage_lease_until <= pg_catalog.clock_timestamp())
  returning * into item;
  if not found then return null; end if;
  select coalesce(pg_catalog.jsonb_agg(object) filter (where not in_use), '[]'),
    coalesce(pg_catalog.jsonb_agg(object ->> 'trash_path') filter (where in_use), '[]')
  into claim_objects, kept_paths
  from (
    select object, item.status <> 'restored'
      and admin_trash_private.live_object(object, item.storage_origin) as in_use
    from pg_catalog.jsonb_array_elements(item.objects) object
  ) manifest;
  return pg_catalog.jsonb_build_object('lease', item.storage_lease, 'objects', claim_objects,
    'kind', item.kind, 'keptPaths', kept_paths);
end;
$$;

create function public.admin_trash_pending_objects(p_limit int default 50) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('trashId', id, 'kind', kind, 'status', status, 'objects', objects)
    order by deleted_at, id), '[]')
  from (
    select id, kind, status, deleted_at, (
      select pg_catalog.jsonb_agg(object) from pg_catalog.jsonb_array_elements(item.objects) object
      where (item.status = 'trashed' and object ->> 'state' = 'pending')
        or (item.status = 'restored' and object ->> 'state' = 'return_pending')
    ) objects from public.admin_trash item
    where (storage_lease_until is null or storage_lease_until <= pg_catalog.statement_timestamp())
      and (
        (status = 'trashed' and expires_at > pg_catalog.statement_timestamp() and objects @> '[{"state":"pending"}]')
        or (status = 'restored' and objects @> '[{"state":"return_pending"}]')
      )
    order by deleted_at, id
    limit greatest(0, least(coalesce(p_limit, 50), 200))
  ) pending
$$;

create function public.admin_trash_list(
  p_kind text default null, p_term text default null, p_search text default null,
  p_limit int default 50, p_offset int default 0, p_history boolean default true
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', item.id, 'kind', item.kind, 'rootId', item.root_id, 'label', item.label,
    'termId', item.term_id, 'termLabel', item.term_label, 'actor', item.actor, 'reason', item.reason,
    'deletedAt', item.deleted_at, 'expiresAt', item.expires_at, 'status', item.status,
    'restoredAt', item.restored_at, 'restoredBy', item.restored_by, 'purgedAt', item.purged_at,
    'objectCount', pg_catalog.jsonb_array_length(item.objects), 'summary', summary.counts
  ) order by item.deleted_at desc, item.id desc), '[]')
  from (
    select * from public.admin_trash
    where (nullif(p_kind, '') is null or kind = p_kind)
      and (p_history or (status = 'trashed' and expires_at > pg_catalog.statement_timestamp()))
      and (nullif(p_term, '') is null or term_id = p_term)
      and (nullif(pg_catalog.btrim(p_search), '') is null
        or pg_catalog.strpos(pg_catalog.lower(label), pg_catalog.lower(pg_catalog.btrim(p_search))) > 0
        or pg_catalog.strpos(pg_catalog.lower(reason), pg_catalog.lower(pg_catalog.btrim(p_search))) > 0
        or pg_catalog.strpos(pg_catalog.lower(actor), pg_catalog.lower(pg_catalog.btrim(p_search))) > 0)
    order by deleted_at desc, id desc
    limit greatest(0, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))
  ) item
  cross join lateral (
    select coalesce(pg_catalog.jsonb_object_agg(t.table_name, t.total), '{}') as counts
    from (
      select captured ->> 'table' as table_name, pg_catalog.count(*) as total
      from pg_catalog.jsonb_array_elements(item.snapshot -> 'rows') captured group by 1
    ) t
  ) summary
$$;

create or replace function public.stamp_document_first_published()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT') and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_row(tg_table_name, admin_trash_private.key_for(tg_relid, pg_catalog.to_jsonb(new))) then
      return new;
    end if;
  end if;
  new.first_published_at := case when tg_op = 'UPDATE' then old.first_published_at end;
  if new.first_published_at is null then
    if tg_table_name = 'finance_documents' then
      if new.status = 'Published' and new.upload_bytes is not null then
        new.first_published_at := pg_catalog.now();
      end if;
    elsif new.is_public then
      new.first_published_at := pg_catalog.now();
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.audit_uploaded_document()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then pg_catalog.to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then pg_catalog.to_jsonb(new) end;
  doc jsonb := coalesce(new_row, old_row);
  context jsonb := coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
begin
  if tg_op = 'INSERT' and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_row(tg_table_name, admin_trash_private.key_for(tg_relid, new_row)) then
      return null;
    end if;
  end if;
  if tg_table_name = 'finance_documents' and doc ->> 'upload_bytes' is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and coalesce(old_row ->> 'is_public', old_row ->> 'status')
    is not distinct from coalesce(new_row ->> 'is_public', new_row ->> 'status') then
    return null;
  end if;
  insert into public.admin_audit_log (actor, action, entity_type, entity_id, "before", "after", request_id, reason)
  values (coalesce(nullif(context ->> 'x-admin-actor', ''), session_user::text),
    'document.' || pg_catalog.lower(tg_op),
    case when doc ->> 'project_id' is not null then 'projects'
         when doc ->> 'meeting_id' is not null then 'meetings' else 'finance_documents' end,
    coalesce(doc ->> 'project_id', doc ->> 'meeting_id', doc ->> 'term_id'),
    old_row, new_row, nullif(context ->> 'x-request-id', ''),
    pg_catalog.convert_from(pg_catalog.decode(nullif(context ->> 'x-admin-reason-b64', ''), 'base64'), 'UTF8'));
  return null;
end;
$$;

create or replace function public.reject_admin_audit_log_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if (tg_table_name = 'admin_audit_log' and tg_op = 'DELETE') and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_change(tg_table_name, pg_catalog.to_jsonb(old), true) then
      return old;
    end if;
  end if;
  if pg_catalog.current_setting('fte.hard_delete_audit', true) = 'on' and current_user = (
    select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure('public.admin_hard_delete(text,text,text,timestamptz,text,text)')
  ) then
    return case when TG_OP = 'DELETE' then OLD else NEW end;
  end if;
  if TG_TABLE_NAME = 'admin_audit_log' and TG_OP = 'UPDATE' and pg_catalog.pg_trigger_depth() = 2
    and pg_catalog.current_setting('fte.rename_receipt_audit', true) = 'on'
    and current_user = (
      select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = pg_catalog.to_regprocedure('public.sync_project_receipt_spend()')
    )
    and (pg_catalog.to_jsonb(OLD) ->> 'entity_type') in ('expense', 'expenses')
    and (pg_catalog.to_jsonb(NEW) - 'entity_id') = (pg_catalog.to_jsonb(OLD) - 'entity_id')
  then
    return NEW;
  end if;
  raise exception 'admin_audit_log is append-only';
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_row(tg_table_name, admin_trash_private.key_for(tg_relid, pg_catalog.to_jsonb(new)))
      or admin_trash_private.restores_change(tg_table_name, pg_catalog.to_jsonb(new)) then
      return new;
    end if;
  end if;
  NEW.updated_at := pg_catalog.clock_timestamp();
  return NEW;
end;
$$;

create or replace function public.touch_event_image_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (tg_op = 'INSERT') and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_row('events', pg_catalog.jsonb_build_object('id', new.event_id)) then
      return new;
    end if;
  end if;
  update public.events set updated_at = pg_catalog.clock_timestamp() where id = coalesce(NEW.event_id, OLD.event_id);
  return coalesce(NEW, OLD);
end;
$$;

create or replace function public.capture_admin_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_headers json;
  reason_header text;
  reason_value text;
begin
  if nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if (tg_op = 'INSERT' and admin_trash_private.restores_row(tg_table_name,
      admin_trash_private.key_for(tg_relid, pg_catalog.to_jsonb(new))))
      or (tg_op = 'UPDATE' and admin_trash_private.restores_change(tg_table_name, pg_catalog.to_jsonb(new))) then
      return coalesce(new, old);
    end if;
  end if;
  begin
    request_headers := pg_catalog.current_setting('request.headers', true)::json;
  exception when others then
    request_headers := '{}'::json;
  end;
  request_headers := coalesce(request_headers, '{}'::json);
  reason_header := nullif(pg_catalog.btrim(request_headers ->> 'x-admin-reason-b64'), '');
  if reason_header is null then
    reason_value := null;
  else
    begin
      reason_value := nullif(pg_catalog.btrim(pg_catalog.convert_from(pg_catalog.decode(reason_header, 'base64'), 'UTF8')), '');
    exception when others then
      reason_value := null;
    end;
  end if;

  insert into public.admin_audit_log (
    actor,
    action,
    entity_type,
    entity_id,
    "before",
    "after",
    request_id,
    reason
  )
  -- The key is resolved from the full row, then the PII column is dropped
  -- from the snapshot that is stored. A feedback row's sender_email is a
  -- citizen's personal address; the audit log needs the transition (status,
  -- topic, text) to render history, not the address, so sender_email is
  -- removed before the snapshot is written. The history view never reads it.
  values (
    coalesce(nullif(pg_catalog.btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text),
    TG_TABLE_NAME || '.' || pg_catalog.lower(TG_OP),
    TG_TABLE_NAME,
    public.admin_audit_entity_key(TG_TABLE_NAME, pg_catalog.to_jsonb(NEW), pg_catalog.to_jsonb(OLD)),
    case when TG_OP in ('UPDATE', 'DELETE') then public.admin_audit_snapshot(TG_TABLE_NAME, pg_catalog.to_jsonb(OLD)) end,
    case when TG_OP in ('INSERT', 'UPDATE') then public.admin_audit_snapshot(TG_TABLE_NAME, pg_catalog.to_jsonb(NEW)) end,
    nullif(pg_catalog.btrim(request_headers ->> 'x-request-id'), ''),
    reason_value
  );

  return coalesce(NEW, OLD);
end;
$$;

create or replace function public.council_payment_closed_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare config jsonb; event jsonb; restoring_child boolean := false;
begin
  if tg_table_name='council_payables' then
    if nullif(old.config->>'closedOutAt','') is not null then raise exception 'collection closed: audited submission corrections only'; end if;
  else
    if tg_op = 'INSERT' and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
      and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
        where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
      if admin_trash_private.restores_row('council_payables', pg_catalog.jsonb_build_object('id', new.payable_id)) then
        return new;
      end if;
      restoring_child := admin_trash_private.restoring();
    end if;
    select p.config into config from public.council_payables p where p.id=new.payable_id for update;
    if nullif(config->>'closedOutAt','') is not null then
      if restoring_child then
        raise exception '% was closed out after this was deleted. Reopen it, then restore.',
          coalesce(nullif(config ->> 'title', ''), 'The payable') using errcode = 'PT409';
      end if;
      if tg_table_name<>'council_payment_submissions' or tg_op<>'UPDATE' then raise exception 'collection closed'; end if;
      -- JSONB equality preserves each historical event, including its position.
      -- Check types separately so missing/JSON-null/non-array histories fail closed.
      if pg_catalog.jsonb_typeof(old.data->'audit') is distinct from 'array'
        or pg_catalog.jsonb_typeof(new.data->'audit') is distinct from 'array'
        then raise exception 'audited correction requires array history'; end if;
      if exists (
        select 1 from pg_catalog.jsonb_array_elements(old.data->'audit') with ordinality as prior(event,position)
        where new.data->'audit'->((prior.position-1)::integer) is distinct from prior.event
      ) then raise exception 'audited correction must preserve historical audit prefix'; end if;
      event := new.data->'audit'->-1;
      if event->>'action' is distinct from 'correction' or pg_catalog.length(pg_catalog.btrim(coalesce(event->>'reason',''))) not between 10 and 1000
        or nullif(pg_catalog.btrim(event->>'actor'),'') is null or pg_catalog.jsonb_array_length(new.data->'audit') <= pg_catalog.jsonb_array_length(old.data->'audit')
        then raise exception 'audited correction required'; end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.council_payment_records_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare config jsonb; history text; restoring_child boolean := false;
begin
  if (tg_op = 'INSERT') and nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null
    and current_user = (select pg_catalog.pg_get_userbyid(proowner) from pg_catalog.pg_proc
      where oid = 'public.admin_trash_restore(uuid,text)'::pg_catalog.regprocedure) then
    if admin_trash_private.restores_row('council_payables', pg_catalog.jsonb_build_object('id', new.payable_id)) then
      return new;
    end if;
    restoring_child := admin_trash_private.restoring();
  end if;
  select p.config into config from public.council_payables p where p.id=new.payable_id for update;
  if tg_op='UPDATE' then
    foreach history in array array['remittances','remittanceCorrections','audit'] loop
      if pg_catalog.jsonb_typeof(coalesce(new.data->history,'[]'::jsonb)) is distinct from 'array'
        or pg_catalog.jsonb_typeof(coalesce(old.data->history,'[]'::jsonb)) is distinct from 'array'
        then raise exception 'collection history must be an array'; end if;
      -- JSONB equality per position: earlier entries are never edited, removed or reordered.
      if exists (
        select 1 from pg_catalog.jsonb_array_elements(coalesce(old.data->history,'[]'::jsonb)) with ordinality as prior(event,position)
        where coalesce(new.data->history,'[]'::jsonb)->((prior.position-1)::integer) is distinct from prior.event
      ) then raise exception 'collection history is append-only'; end if;
    end loop;
  end if;
  if nullif(config->>'closedOutAt','') is not null
    and (tg_op<>'UPDATE' or new.data->'roster' is distinct from old.data->'roster') then
    if restoring_child then
      raise exception '% was closed out after this was deleted. Reopen it, then restore.',
        coalesce(nullif(config ->> 'title', ''), 'The payable') using errcode = 'PT409';
    end if;
    raise exception 'collection closed';
  end if;
  return new;
end;
$$;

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
  storage_paths jsonb;
  trash_id uuid;
  trash_term text;
begin
  if nullif(pg_catalog.btrim(p_actor), '') is null or p_id is null or p_confirmation is null
    or coalesce(pg_catalog.char_length(pg_catalog.btrim(p_reason)), 0) not between 10 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'Provide an item, confirmation and a reason of 10 to 500 characters.' using errcode = 'PT422';
  end if;

  case p_kind
    when 'payable' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:hard-delete-payment', 0));
      select config, config ->> 'title', version into target_data, target_label, target_version
        from public.council_payables where id = p_id for update;
    when 'payment_submission' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:hard-delete-payment', 0));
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

  if p_kind = 'payable' then
    trash_term := target_data ->> 'termId';
  elsif p_kind = 'payment_submission' then
    select payable.config ->> 'termId' into trash_term from public.council_payables payable where id = parent_id;
  else
    select event.term_id into trash_term from public.events event
      join public.event_attendance_events attendance on attendance.public_event_id = event.id
      where attendance.id = parent_id;
  end if;
  trash_id := admin_trash_private.start_capture(p_kind, p_id::text, target_label, trash_term, p_actor, p_reason);

  select coalesce(pg_catalog.jsonb_agg(path order by path), '[]'::jsonb) into storage_paths
    from pg_catalog.unnest(public.admin_hard_delete_stage2_rows(p_kind, p_id, parent_id, target_data)) as path;

  insert into public.admin_tombstones (entity_kind, entity_id, label, actor, reason)
    values (p_kind, p_id::text, target_label, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason));

  perform admin_trash_private.finish_capture(trash_id, p_kind, storage_paths);
  return pg_catalog.jsonb_build_object('id', p_id, 'label', target_label, 'storagePaths', storage_paths, 'trashId', trash_id);
end;
$$;

create or replace function public.admin_hard_delete(
  p_kind text,
  p_id text,
  p_term_id text,
  p_expected_updated_at timestamptz,
  p_actor text,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target_table text;
  key_column text := 'id';
  label_column text;
  audit_kinds text[];
  target_row jsonb;
  target_term text;
  label text;
  candidate_paths text[];
  storage_paths jsonb;
  decision_date date;
  current_term_id text;
  cascade_table text;
  officer_ids text[];
  scope_prefix text;
  audit_prior text;
  clearance_term_prior text;
  deleted_message_ids text[];
  historical_paths text[];
  record_path text;
  competing_paths text[];
  linked_source record;
  shared_attendance_ids text[];
  shared_payable_ids text[];
  stage2_paths text[] := array[]::text[];
  removed_student_ids text[];
  trash_id uuid;
begin
  if nullif(pg_catalog.btrim(p_actor), '') is null or p_id is null
    or coalesce(pg_catalog.char_length(pg_catalog.btrim(p_reason)), 0) not between 10 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'Provide an item and a reason of 10 to 500 characters.' using errcode = 'PT422';
  end if;

  case p_kind
    when 'project' then target_table := 'projects'; label_column := 'name'; audit_kinds := array['project', 'projects'];
    when 'event' then target_table := 'events'; label_column := 'title'; audit_kinds := array['event', 'events'];
    when 'expense' then target_table := 'expenses'; key_column := 'receipt'; label_column := 'receipt'; audit_kinds := array['expense', 'expenses'];
    when 'record' then target_table := 'official_records'; label_column := 'title'; audit_kinds := array['record', 'official_record', 'official_records'];
    when 'meeting' then target_table := 'meetings'; label_column := 'title'; audit_kinds := array['meeting', 'meetings'];
    when 'officer' then target_table := 'officers'; label_column := 'name'; audit_kinds := array['officer', 'officers'];
    when 'message' then target_table := 'messages'; label_column := 'topic'; audit_kinds := array['message', 'messages'];
    when 'term' then target_table := 'academic_terms'; label_column := 'label'; audit_kinds := array['term', 'academic_term', 'academic_terms'];
    else raise exception 'Choose a deletable item.' using errcode = 'PT422';
  end case;

  if p_kind = 'term' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:terms', 0));
    decision_date := (pg_catalog.clock_timestamp() at time zone 'Asia/Manila')::date;
    select id into current_term_id from public.academic_terms
      where council_id = 'fte-ssc' and publication_status = 'published'
        and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
      order by is_current desc, starts_on desc, id desc limit 1;
    if p_id = current_term_id then
      raise exception 'Set another published term as current before deleting this term.' using errcode = 'PT409';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:hard-delete-payment', 0));
    lock table public.council_payables in share row exclusive mode;
    lock table public.academic_terms, public.event_attendance_events, public.events in row exclusive mode;
    lock table public.clearance_configuration_heads, public.clearance_configuration_history,
      public.clearance_template_versions in share mode;
  elsif p_kind not in ('event', 'message') then
    if p_term_id is null or p_term_id = '' then
      raise exception 'An academic term is required.' using errcode = 'PT422';
    end if;
    scope_prefix := ' and target.term_id = $2';
  end if;

  if p_kind = 'project' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('project_receipts:' || p_term_id, 0));
  end if;

  execute pg_catalog.format(
    'select pg_catalog.to_jsonb(target) from public.%I target where target.council_id = ''fte-ssc'' and target.%I = $1%s for update',
    target_table, key_column, coalesce(scope_prefix, '')
  ) into target_row using p_id, p_term_id;
  if target_row is null then
    raise exception 'This item was not found.' using errcode = 'PT404';
  end if;
  if target_row ? 'updated_at' and (
    p_expected_updated_at is null or
    (target_row ->> 'updated_at')::timestamptz is distinct from p_expected_updated_at
  ) then
    raise exception 'Someone changed this item. Reload and review.' using errcode = 'PT409';
  end if;
  label := coalesce(nullif(target_row ->> label_column, ''), case when p_kind = 'term'
    then 'AY ' || pg_catalog.replace(target_row ->> 'academic_year', '-', '–') || ' · ' || (target_row ->> 'name')
    else 'DELETE'
  end);
  target_term := target_row ->> 'term_id';

  if p_kind = 'term' then
    -- The locked term bars new FK references. Lock its existing content before
    -- taking the media inventory so concurrent edits cannot change that set.
    perform 1 from public.clearance_roster_revision where singleton for update;
    foreach cascade_table in array array['events', 'expenses', 'projects', 'officers',
      'meetings', 'official_records', 'finance_documents', 'reports',
      'clearance_configuration_heads', 'clearance_template_versions', 'clearance_cases',
      'clearance_office_requests', 'clearance_roster_plans', 'clearance_roster_import_receipts'] loop
      execute pg_catalog.format('select 1 from public.%I where term_id = $1 for update', cascade_table) using p_id;
    end loop;
    select pg_catalog.array_agg(id) into officer_ids from public.officers where term_id = p_id;
  elsif p_kind = 'officer' then
    officer_ids := array[p_id];
  end if;

  trash_id := admin_trash_private.start_capture(p_kind, p_id, label,
    case when p_kind = 'term' then p_id else target_term end, p_actor, p_reason);

  select pg_catalog.array_agg(distinct ref.path) into candidate_paths
    from public.admin_hard_delete_media_refs ref
    where ref.path is not null and ref.path <> ''
      and ((p_kind = 'term' and ref.term_id = p_id)
        or (ref.source = target_table and ref.id = p_id and ref.term_id = target_term));

  if p_kind = 'expense' then
    -- The existing expense UPDATE trigger takes the same lock after its row lock.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('project_receipts:' || target_term, 0));
    update public.projects project
      set details = public.admin_hard_delete_project_details(project.details - 'linkedReceipt', p_kind, p_id) || pg_catalog.jsonb_build_object(
        'linkedReceipts', pg_catalog.to_jsonb(pg_catalog.array_remove(public.project_receipt_ids(project.details), p_id)),
        'budgetSpentCents', (
          select coalesce(pg_catalog.sum(expense.amount_cents), 0)
            from public.expenses expense where expense.term_id = target_term
              and expense.receipt <> p_id
              and expense.receipt = any(public.project_receipt_ids(project.details))
        )
      )
      where project.term_id = target_term and p_id = any(public.project_receipt_ids(project.details));
    update public.projects project
      set details = public.admin_hard_delete_project_details(project.details, p_kind, p_id)
      where project.term_id = target_term
        and project.details is distinct from public.admin_hard_delete_project_details(project.details, p_kind, p_id);
  elsif p_kind = 'record' then
    -- Keep known alternate paths and ambiguous links owned by another catalog.
    record_path := coalesce(public.legacy_project_document_normalize_path(target_row ->> 'file_path'),
      case when p_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
        then '/documents/' || p_id || '.pdf' end);
    competing_paths := public.legacy_project_document_competing_paths(target_term, p_id, 'official_records');
    update public.projects project
      set details = public.admin_hard_delete_project_details(
        project.details, p_kind, p_id, record_path, competing_paths)
      where project.council_id = 'fte-ssc' and project.term_id = target_term
        and project.details -> 'documents' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', p_id))
        and project.details is distinct from public.admin_hard_delete_project_details(
          project.details, p_kind, p_id, record_path, competing_paths);
  end if;

  begin
    if p_kind = 'term' then
      with surviving_templates as (
        select version.definition as doc
        from public.clearance_template_versions version
        join public.academic_terms term on term.id = version.term_id and term.id <> p_id
        union all
        select template.doc
        from public.clearance_configuration_history history
        join public.academic_terms term on term.id = history.term_id and term.id <> p_id
        cross join lateral (
          select pg_catalog.jsonb_path_query(history.state, '$.versions[*].draft.template')
          union all
          select pg_catalog.jsonb_path_query(history.state, '$.approvals[*].template')
        ) as template(doc)
      ), refs as (
        select source.ref
        from surviving_templates template
        cross join lateral (
          select pg_catalog.jsonb_path_query(template.doc, '$.requirements[*]')
          union all
          select pg_catalog.jsonb_path_query(template.doc, '$.sourcePlan.bindings[*]')
        ) as source(ref)
      )
      select coalesce(pg_catalog.array_agg(distinct pg_catalog.lower(ref ->> 'sourceId'))
          filter (where ref ->> 'kind' = 'attendance' and ref ->> 'sourceId' is not null), array[]::text[]),
        coalesce(pg_catalog.array_agg(distinct pg_catalog.lower(ref ->> 'sourceId'))
          filter (where ref ->> 'kind' = 'payment' and ref ->> 'sourceId' is not null), array[]::text[])
        into shared_attendance_ids, shared_payable_ids
        from refs;

      for linked_source in
        select attendance.id, attendance.data
        from public.event_attendance_events attendance
        join public.events event on event.id = attendance.public_event_id and event.term_id = p_id
        where not (attendance.id::text = any(shared_attendance_ids))
        order by attendance.id for update of attendance
      loop
        stage2_paths := stage2_paths || public.admin_hard_delete_stage2_rows(
          'attendance_event', linked_source.id, linked_source.id, linked_source.data);
      end loop;

      clearance_term_prior := pg_catalog.current_setting('fte.hard_delete_clearance_term', true);
      perform pg_catalog.set_config('fte.hard_delete_clearance_term', p_id, true);

      delete from public.clearance_request_resolutions resolution using public.clearance_cases clearance_case
        where resolution.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_request_fences fence using public.clearance_cases clearance_case
        where fence.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_case_audit audit using public.clearance_cases clearance_case
        where audit.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_cases where term_id = p_id;
      delete from public.clearance_template_versions where term_id = p_id;
      delete from public.clearance_configuration_history where term_id = p_id;
      delete from public.clearance_configuration_heads where term_id = p_id;
      delete from public.clearance_initialization_receipts where term_id = p_id;

      delete from public.clearance_office_audit audit using public.clearance_office_requests request
        where audit.request_id = request.request_id and request.term_id = p_id;
      delete from public.clearance_office_requests where term_id = p_id;
      delete from public.clearance_office_precancellations where term_id = p_id;
      delete from public.clearance_office_management_grants where term_id = p_id;
      delete from public.clearance_payment_policy_approvals where term_id = p_id;
      delete from public.clearance_term_policies where term_id = p_id;

      delete from public.clearance_roster_import_audit where term_id = p_id;
      delete from public.clearance_roster_import_receipts where term_id = p_id;
      delete from public.clearance_roster_plan_audit where term_id = p_id;
      delete from public.clearance_roster_plans where term_id = p_id;
      delete from public.clearance_roster_recovery_journal where term_id = p_id;
      with removed as (delete from public.clearance_roster_memberships where term_id = p_id returning student_id)
      select pg_catalog.array_agg(student_id) into removed_student_ids from removed;
      if removed_student_ids is not null then
        update public.clearance_roster_revision set revision = revision + 1 where singleton;
      end if;
      delete from public.clearance_roster_import_grants where term_id = p_id;
      delete from public.clearance_access_grants where term_id = p_id;
      delete from public.clearance_roster_identities identity
        where identity.student_id = any(removed_student_ids)
          and not exists (select 1 from public.clearance_roster_memberships membership
            where membership.student_id = identity.student_id)
          and not exists (select 1 from public.clearance_cases clearance_case
            where pg_catalog.upper(pg_catalog.btrim(clearance_case.student_id)) = identity.student_id)
          and not exists (select 1 from public.clearance_access_grants grant_row
            where grant_row.subject like 'env:%'
              and pg_catalog.upper(pg_catalog.substr(grant_row.subject, 5)) = identity.student_id)
          and not exists (select 1 from public.clearance_roster_import_grants grant_row
            where pg_catalog.upper(grant_row.subject) in (identity.student_id, 'ENV:' || identity.student_id));

      delete from public.admin_deletion_approvals where term_id = p_id;
      with deleted_messages as (delete from public.messages where term_id = p_id returning id)
      select pg_catalog.array_agg(id) into deleted_message_ids from deleted_messages;
      perform pg_catalog.set_config('fte.hard_delete_clearance_term', coalesce(clearance_term_prior, ''), true);
    end if;
    execute pg_catalog.format(
      'delete from public.%I target where target.council_id = ''fte-ssc'' and target.%I = $1%s',
      target_table, key_column, coalesce(scope_prefix, '')
    ) using p_id, p_term_id;
    if p_kind = 'term' then
      update public.council_payables payable set config = payable.config - array['termId', 'councilId']
        where payable.config ->> 'termId' = p_id and payable.id::text = any(shared_payable_ids);
      for linked_source in
        select payable.id, payable.config
        from public.council_payables payable where payable.config ->> 'termId' = p_id
        order by payable.id for update
      loop
        stage2_paths := stage2_paths || public.admin_hard_delete_stage2_rows(
          'payable', linked_source.id, null, linked_source.config);
      end loop;
    end if;
  exception when foreign_key_violation then
    if p_kind = 'term' then
      raise exception 'This term is still referenced by protected administration records.' using errcode = 'PT409';
    end if;
    raise;
  end;

  update public.admin_accounts account
    set officer_id = null, version = version + 1, updated_at = pg_catalog.clock_timestamp()
    where account.council_id = 'fte-ssc' and account.officer_id = any(officer_ids)
      and not exists (select 1 from public.officers officer
        where officer.council_id = account.council_id and officer.id = account.officer_id);

  audit_prior := pg_catalog.current_setting('fte.hard_delete_audit', true);
  perform pg_catalog.set_config('fte.hard_delete_audit', 'on', true);
  with purged as (delete from public.admin_audit_log audit
    where (audit.entity_type = any(audit_kinds) and audit.entity_id = p_id and (
        p_kind not in ('officer', 'expense', 'record')
        or coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term
        or (coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') is null
          and case p_kind
            when 'officer' then not exists (select 1 from public.officers where id = p_id)
            when 'expense' then not exists (select 1 from public.expenses where receipt = p_id)
            when 'record' then not exists (select 1 from public.official_records where id = p_id)
          end)
      ))
      or (audit.entity_type in ('meeting_attendance', 'attendance') and (
        (p_kind = 'meeting' and pg_catalog.split_part(audit.entity_id, ':', 1) = p_id)
        or (p_kind = 'officer' and pg_catalog.split_part(audit.entity_id, ':', 2) = p_id
          and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term)
      ))
      or (p_kind = 'term' and audit.entity_type = 'term_funds' and audit.entity_id = p_id)
      or (p_kind = 'term' and audit.entity_type in ('message', 'messages')
        and audit.entity_id = any(deleted_message_ids))
      or (p_kind = 'term' and audit.entity_type in (
        'event', 'events', 'expense', 'expenses', 'project', 'projects', 'officer', 'officers',
        'meeting', 'meetings', 'meeting_attendance', 'attendance', 'record', 'official_record',
        'official_records', 'finance_document', 'finance_documents', 'report', 'reports', 'term_funds',
        'message', 'messages'
      ) and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = p_id)
    returning audit."before", audit."after"
  ), snapshots as (
    select snapshot from purged cross join lateral
      (values (purged."before"), (purged."after")) as data(snapshot)
  )
  select pg_catalog.array_agg(distinct path) into historical_paths
    from snapshots cross join lateral (
      select snapshot ->> 'cover' as path
      union all select snapshot ->> 'portrait_path'
      union all select snapshot ->> 'file_path'
      union all select snapshot ->> 'minutes_file_path'
      union all select image ->> 'src' from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(snapshot -> 'event_images') = 'array'
          then snapshot -> 'event_images' else '[]'::jsonb end
      ) image
    ) as media
    where path is not null and path <> '';
  if p_kind in ('expense', 'record') then
    -- Project history can hold a different term in each snapshot.
    with cleaned as (
      select audit.id,
        case when pg_catalog.jsonb_typeof(audit."before" -> 'details') = 'object'
          and (p_kind = 'expense' or (audit."before" ->> 'term_id' = target_term
            and coalesce(audit."before" ->> 'council_id', 'fte-ssc') = 'fte-ssc'))
          then pg_catalog.jsonb_set(audit."before", '{details}', public.admin_hard_delete_project_details(
            audit."before" -> 'details', p_kind, p_id, record_path, competing_paths))
          else audit."before" end as before_value,
        case when pg_catalog.jsonb_typeof(audit."after" -> 'details') = 'object'
          and (p_kind = 'expense' or (audit."after" ->> 'term_id' = target_term
            and coalesce(audit."after" ->> 'council_id', 'fte-ssc') = 'fte-ssc'))
          then pg_catalog.jsonb_set(audit."after", '{details}', public.admin_hard_delete_project_details(
            audit."after" -> 'details', p_kind, p_id, record_path, competing_paths))
          else audit."after" end as after_value
      from public.admin_audit_log audit
      where audit.entity_type in ('project', 'projects')
        and (coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term
          or (p_kind = 'record' and audit."before" ->> 'term_id' = target_term))
    )
    update public.admin_audit_log audit set "before" = cleaned.before_value, "after" = cleaned.after_value
      from cleaned
      where audit.id = cleaned.id
        and (audit."before" is distinct from cleaned.before_value or audit."after" is distinct from cleaned.after_value);
  end if;
  perform pg_catalog.set_config('fte.hard_delete_audit', coalesce(audit_prior, 'off'), true);

  insert into public.admin_tombstones (entity_kind, entity_id, label, actor, reason)
    values (p_kind, p_id, label, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason));

  select coalesce(pg_catalog.jsonb_agg(candidate.object_path order by candidate.object_path), '[]'::jsonb) into storage_paths
    from (select distinct pg_catalog.unnest(candidate_paths || historical_paths || stage2_paths) as object_path) as candidate
    where not exists (select 1 from public.admin_hard_delete_media_refs ref where ref.path = candidate.object_path)
      and (p_kind <> 'term' or (
        (candidate.object_path = any(stage2_paths) or (
          candidate.object_path not like 'council-payment-proofs/%'
          and candidate.object_path not like 'event-attendance-excuses/%'
        ))
        and not exists (select 1 from public.council_payables payable
          cross join lateral public.admin_payable_media_paths(payable.config) as ref
          where ref = candidate.object_path)
        and not exists (select 1 from public.council_payment_submissions
          where data -> 'method' ->> 'qrUrl' = candidate.object_path)
        and not exists (select 1 from public.council_payment_audit
          cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
          cross join lateral public.admin_payable_media_paths(snapshots.config) as ref
          where ref = candidate.object_path)
      ));
  perform admin_trash_private.finish_capture(trash_id, p_kind, storage_paths);
  return pg_catalog.jsonb_build_object('id', p_id, 'label', label, 'storagePaths', storage_paths, 'trashId', trash_id);
end;
$$;

create or replace function public.admin_delete_legacy_document(
  p_section text,
  p_term_id text,
  p_id text,
  p_title text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  headers jsonb := coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  reason text;
  decision_date date;
  current_term_id text;
  target_path text;
  trash_id uuid;
  projects_changed boolean;
begin
  if p_section is null or p_section not in ('finances', 'records')
    or p_term_id is null or p_term_id !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_id is null or p_id !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_title is null or pg_catalog.char_length(p_title) not between 1 and 2048 then
    raise exception 'Choose a document entry.' using errcode = 'PT422';
  end if;

  begin
    reason := pg_catalog.btrim(pg_catalog.convert_from(pg_catalog.decode(headers ->> 'x-admin-reason-b64', 'base64'), 'UTF8'));
  exception when others then
    reason := null;
  end;
  if nullif(pg_catalog.btrim(headers ->> 'x-admin-actor'), '') is null
    or reason is null or pg_catalog.char_length(reason) not between 10 and 500 or reason ~ '[[:cntrl:]]' then
    raise exception 'An administrator and deletion reason are required.' using errcode = 'PT422';
  end if;

  -- Match admin_manage_term's flag-first, Manila-date fallback after taking
  -- its lifecycle lock. Lock the term row against new foreign-key references.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:terms', 0));
  decision_date := (pg_catalog.clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id
    from public.academic_terms
    where council_id = 'fte-ssc' and publication_status = 'published'
      and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
    order by is_current desc, starts_on desc, id desc
    limit 1 for update;
  if current_term_id is null or p_term_id <> current_term_id then
    return pg_catalog.jsonb_build_object('status', 'term_changed');
  end if;

  if p_section = 'finances' then
    select file_path into target_path from public.finance_documents
      where council_id = 'fte-ssc' and term_id = current_term_id
        and id = p_id and title = p_title and upload_bytes is null
      for update;
  else
    select file_path into target_path from public.reports
      where council_id = 'fte-ssc' and term_id = current_term_id
        and id = p_id and title = p_title
      for update;
  end if;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'entry_changed');
  end if;

  trash_id := admin_trash_private.start_capture('legacy_document', p_id, p_title, p_term_id,
    headers ->> 'x-admin-actor', reason);
  if p_section = 'finances' then
    delete from public.finance_documents where council_id = 'fte-ssc' and term_id = current_term_id and id = p_id;
  else
    delete from public.reports where council_id = 'fte-ssc' and term_id = current_term_id and id = p_id;
  end if;

  projects_changed := public.prune_legacy_project_document_links(current_term_id, p_id, target_path, false);
  perform admin_trash_private.finish_capture(trash_id, 'legacy_document', '[]');
  return pg_catalog.jsonb_build_object('status', 'deleted', 'projectsChanged', projects_changed,
    'trashId', trash_id, 'storagePaths', '[]'::jsonb);
end;
$$;


create function public.admin_trash_uploaded_document(
  p_section text,
  p_parent_id text,
  p_term_id text,
  p_document_id uuid,
  p_name text,
  p_mime text,
  p_bytes integer,
  p_is_public boolean,
  p_was_public boolean,
  p_approval_scoped boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  headers jsonb := coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb, '{}');
  actor text := nullif(pg_catalog.btrim(headers ->> 'x-admin-actor'), '');
  reason text;
  decision_date date;
  current_term_id text;
  storage_paths jsonb;
  object_path text;
  trash_id uuid;
  exists_row boolean;
begin
  if p_section is null or p_section not in ('projects', 'meetings', 'finances')
    or p_parent_id is null or p_term_id is null or p_document_id is null
    or p_is_public is null or p_was_public is null or p_approval_scoped is null then
    return pg_catalog.jsonb_build_object('status', 'document_changed');
  end if;
  begin
    reason := nullif(pg_catalog.btrim(pg_catalog.convert_from(pg_catalog.decode(headers ->> 'x-admin-reason-b64', 'base64'), 'UTF8')), '');
  exception when character_not_in_repertoire or invalid_parameter_value then
    raise exception 'Provide a valid deletion reason.' using errcode = 'PT422';
  end;
  if actor is null or pg_catalog.char_length(reason) > 500 or reason ~ '[[:cntrl:]]'
    or ((p_was_public or p_is_public) and coalesce(pg_catalog.char_length(reason), 0) < 10) then
    raise exception 'An administrator and deletion reason are required.' using errcode = 'PT422';
  end if;
  if p_approval_scoped then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fte-ssc:terms', 0));
    decision_date := (pg_catalog.clock_timestamp() at time zone 'Asia/Manila')::date;
    select id into current_term_id from public.academic_terms
      where council_id = 'fte-ssc' and publication_status = 'published'
        and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
      order by is_current desc, starts_on desc, id desc limit 1;
    if current_term_id is distinct from p_term_id then
      return pg_catalog.jsonb_build_object('status', 'term_changed');
    end if;
  end if;

  if p_section = 'finances' then
    select true into exists_row from public.finance_documents
      where id = p_document_id::text and term_id = p_term_id and p_parent_id = p_term_id
        and council_id = 'fte-ssc' and upload_bytes = p_bytes and title = p_name and format = p_mime
        and status = case when p_is_public then 'Published' else 'Draft' end
        and (first_published_at is not null) = p_was_public for update;
  else
    select true into exists_row from public.council_document_attachments
      where id = p_document_id and term_id = p_term_id
        and (case when p_section = 'projects' then project_id else meeting_id end) = p_parent_id
        and name = p_name and mime = p_mime and bytes = p_bytes
        and is_public = p_is_public and (first_published_at is not null) = p_was_public for update;
  end if;
  if exists_row is not true then
    return pg_catalog.jsonb_build_object('status', 'document_changed');
  end if;

  object_path := 'council-documents/' || p_document_id::text || case p_mime
    when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg'
    when 'image/png' then '.png' when 'image/webp' then '.webp' end;
  if object_path is null then
    return pg_catalog.jsonb_build_object('status', 'document_changed');
  end if;
  trash_id := admin_trash_private.start_capture('uploaded_document', p_document_id::text, p_name,
    p_term_id, actor, coalesce(reason, 'Removed uploaded document.'));
  if p_section = 'finances' then
    delete from public.finance_documents
      where id = p_document_id::text and term_id = p_term_id and council_id = 'fte-ssc';
  else
    delete from public.council_document_attachments where id = p_document_id;
  end if;
  storage_paths := case when exists (
    select 1 from public.admin_hard_delete_media_refs where path = object_path
  ) then '[]'::jsonb else pg_catalog.jsonb_build_array(object_path) end;
  perform admin_trash_private.finish_capture(trash_id, 'uploaded_document', storage_paths);
  return pg_catalog.jsonb_build_object('status', 'deleted', 'id', p_document_id, 'label', p_name,
    'storagePaths', storage_paths, 'trashId', trash_id);
end;
$$;

revoke all on all functions in schema admin_trash_private from public, anon, authenticated, service_role;

revoke all on function
  public.admin_trash_restore(uuid, text),
  public.admin_trash_purge(uuid, boolean),
  public.admin_trash_mark_purged(uuid[]),
  public.admin_trash_object_state(uuid, jsonb, uuid),
  public.admin_trash_list(text, text, text, integer, integer, boolean),
  public.admin_trash_claim_storage(uuid, text),
  public.admin_trash_pending_objects(integer),
  public.admin_trash_uploaded_document(text, text, text, uuid, text, text, integer, boolean, boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_trash_restore(uuid, text),
  public.admin_trash_purge(uuid, boolean),
  public.admin_trash_mark_purged(uuid[]),
  public.admin_trash_object_state(uuid, jsonb, uuid),
  public.admin_trash_list(text, text, text, integer, integer, boolean),
  public.admin_trash_claim_storage(uuid, text),
  public.admin_trash_pending_objects(integer),
  public.admin_trash_uploaded_document(text, text, text, uuid, text, text, integer, boolean, boolean, boolean)
  to service_role;

notify pgrst, 'reload schema';

commit;
