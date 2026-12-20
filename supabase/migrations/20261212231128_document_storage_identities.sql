begin;

-- Keep historical IDs reserved: a deleted path may still have a valid signed URL
-- or an object retained in Trash.
create table admin_trash_private.document_ids (id uuid primary key);
insert into admin_trash_private.document_ids
select id from public.council_document_attachments
union
select id::uuid from public.finance_documents
where id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
union
select pg_catalog.split_part(object ->> 'path', '.', 1)::uuid
from public.admin_trash, lateral pg_catalog.jsonb_array_elements(objects) object
where object ->> 'bucket' = 'council-documents'
union
select pg_catalog.split_part(name, '.', 1)::uuid from storage.objects
where bucket_id = 'council-documents'
  and name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$';

create function public.admin_reserve_document_id() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  reserved uuid;
begin
  loop
    insert into admin_trash_private.document_ids values (pg_catalog.gen_random_uuid())
      on conflict do nothing returning id into reserved;
    if found then return reserved; end if;
  end loop;
end;
$$;

-- The client token deduplicates retries within one actor and parent. Restoring a
-- row preserves its storage identity without claiming the retry slot again.
alter table public.council_document_attachments add column upload_request_key text;
alter table public.finance_documents add column upload_request_key text;
create unique index council_attachment_request_key_idx
  on public.council_document_attachments (upload_request_key) where upload_request_key is not null;
create unique index finance_upload_request_key_idx
  on public.finance_documents (upload_request_key) where upload_request_key is not null;

create function admin_trash_private.clear_restored_upload_key() returns trigger
language plpgsql set search_path = '' as $$
begin
  if nullif(pg_catalog.current_setting('fte.trash_restore', true), '') is not null then
    new.upload_request_key := null;
  end if;
  return new;
end;
$$;
create trigger clear_restored_upload_key before insert on public.council_document_attachments
  for each row execute function admin_trash_private.clear_restored_upload_key();
create trigger clear_restored_upload_key before insert on public.finance_documents
  for each row execute function admin_trash_private.clear_restored_upload_key();

create function admin_trash_private.document_path_owners(p_path text) returns bigint
language sql stable set search_path = '' as $$
  select pg_catalog.count(*) from (
    select mime from public.council_document_attachments
      where id = case when p_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
        then pg_catalog.split_part(p_path, '.', 1)::uuid end
    union all
    select format from public.finance_documents
      where id = pg_catalog.split_part(p_path, '.', 1) and upload_bytes is not null
  ) documents
  where mime = case pg_catalog.split_part(p_path, '.', 2)
    when 'pdf' then 'application/pdf' when 'jpg' then 'image/jpeg'
    when 'png' then 'image/png' when 'webp' then 'image/webp' end
$$;

-- Persist failed returns even after the Trash history is pruned. The Storage
-- object ID follows an ordinary bucket move; another upload at the same name
-- has a different ID.
create table admin_trash_private.document_return_holds (
  trash_id uuid not null,
  path text not null,
  object_id uuid,
  primary key (trash_id, path)
);
create index document_return_holds_path_idx on admin_trash_private.document_return_holds(path);

-- Serialize concurrent admin_trash writers from the backfill snapshot read
-- through track_document_returns trigger installation and commit.
lock table public.admin_trash in share row exclusive mode;

-- For older manifests, use the object at the original Trash location or a
-- uniquely owned live object that predates deletion. A newer object at the
-- destination is not evidence of a return. Key holds by the original source
-- trash ID when an entry was transferred so track_document_returns() releases
-- the hold cleanly on genuine restore.
with backfill_candidates as (
  select
    item.id as item_id,
    item.status as item_status,
    item.deleted_at as item_deleted_at,
    entry,
    case
      when nullif(entry ->> 'source_trash_id', '') is null then item.id
      when (entry ->> 'source_trash_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then coalesce(nullif(entry ->> 'source_trash_id', '')::uuid, item.id)
      else null
    end as resolved_trash_id
  from public.admin_trash item
  cross join lateral pg_catalog.jsonb_array_elements(item.objects) entry
  where item.status <> 'purged'
    and entry ->> 'bucket' = 'council-documents'
)
insert into admin_trash_private.document_return_holds (trash_id, path, object_id)
select
  candidate.resolved_trash_id,
  candidate.entry ->> 'path',
  coalesce(trashed.id, live.id)
from backfill_candidates candidate
left join public.admin_trash source_item
  on source_item.id = candidate.resolved_trash_id
left join storage.objects trashed
  on trashed.bucket_id = 'trash'
  and trashed.name = candidate.entry ->> 'trash_path'
  and trashed.created_at <= coalesce(source_item.deleted_at, candidate.item_deleted_at)
left join storage.objects live
  on live.bucket_id = 'council-documents'
  and live.name = candidate.entry ->> 'path'
  and live.created_at <= least(candidate.item_deleted_at, coalesce(source_item.deleted_at, candidate.item_deleted_at))
  and (candidate.item_status = 'restored' or candidate.entry ->> 'state' = 'pending')
  and admin_trash_private.document_path_owners(live.name) =
    case when candidate.item_status = 'restored' then 1 else 0 end
where candidate.item_status <> 'restored'
  or candidate.entry ->> 'state' <> 'returned'
  or live.id is null
  or trashed.id is not null;

-- A legacy collision may leave a shared path out of the move manifest. Keep
-- a hold when a deleted upload still shares its path with another live upload.
create function admin_trash_private.hold_shared_uploads(p_id uuid, p_snapshot jsonb) returns void
language sql set search_path = '' as $$
  insert into admin_trash_private.document_return_holds (trash_id, path)
  select p_id, object.path
  from pg_catalog.jsonb_array_elements(p_snapshot -> 'rows') entry
  cross join lateral admin_trash_private.row_media_refs(entry ->> 'table', entry -> 'row') ref
  cross join lateral (select pg_catalog.split_part(ref, '/', 2) as path) object
  where (entry ->> 'table' = 'council_document_attachments'
      or (entry ->> 'table' = 'finance_documents' and entry -> 'row' ->> 'upload_bytes' is not null))
    and ref ~ '^council-documents/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
    and admin_trash_private.document_path_owners(object.path) > 0
  on conflict do nothing
$$;
select admin_trash_private.hold_shared_uploads(id, snapshot)
  from public.admin_trash where status in ('trashed', 'purging');

create function admin_trash_private.track_document_returns() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  object_path text;
begin
  if old.snapshot is null and new.snapshot is not null and new.status = 'trashed' then
    insert into admin_trash_private.document_return_holds
    select new.id, object ->> 'path', live.id
    from pg_catalog.jsonb_array_elements(new.objects) object
    left join storage.objects live on live.bucket_id = 'council-documents'
      and live.name = object ->> 'path' and live.created_at <= new.deleted_at
      and admin_trash_private.document_path_owners(live.name) = 0
    where object ->> 'bucket' = 'council-documents';
    perform admin_trash_private.hold_shared_uploads(new.id, new.snapshot);
  elsif new.status = 'restored' then
    for entry in select value from pg_catalog.jsonb_array_elements(new.objects) object
      where object.value ->> 'bucket' = 'council-documents'
    loop
      object_path := entry ->> 'path';
      if entry ->> 'state' = 'returned' and not old.objects @> pg_catalog.jsonb_build_array(entry) then
        delete from admin_trash_private.document_return_holds hold
          using storage.objects live
          where hold.trash_id = coalesce(nullif(entry ->> 'source_trash_id', '')::uuid, new.id)
            and hold.path = object_path and live.id = hold.object_id
            and live.bucket_id = 'council-documents' and live.name = object_path;
        if not found then
          select pg_catalog.jsonb_agg(
            case when object.value = entry
              then pg_catalog.jsonb_set(entry, '{state}', '"return_pending"')
              else object.value end order by object.position)
          into new.objects
          from pg_catalog.jsonb_array_elements(new.objects) with ordinality object(value, position);
        end if;
      end if;
    end loop;
  end if;
  return new;
end;
$$;
create trigger track_document_returns before update of objects on public.admin_trash
  for each row execute function admin_trash_private.track_document_returns();

create function public.admin_document_download_ready(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from storage.objects where bucket_id = 'council-documents' and name = p_path)
    and admin_trash_private.document_path_owners(p_path) = 1
    and not exists (select 1 from admin_trash_private.document_return_holds where path = p_path)
$$;

revoke all on table
  admin_trash_private.document_ids,
  admin_trash_private.document_return_holds
  from public, anon, authenticated, service_role;
revoke all on function
  admin_trash_private.clear_restored_upload_key(),
  admin_trash_private.document_path_owners(text),
  admin_trash_private.hold_shared_uploads(uuid, jsonb),
  admin_trash_private.track_document_returns()
  from public, anon, authenticated, service_role;

revoke all on function public.admin_reserve_document_id(),
  public.admin_document_download_ready(text) from public, anon, authenticated;
grant execute on function public.admin_reserve_document_id(),
  public.admin_document_download_ready(text) to service_role;

notify pgrst, 'reload schema';

commit;
