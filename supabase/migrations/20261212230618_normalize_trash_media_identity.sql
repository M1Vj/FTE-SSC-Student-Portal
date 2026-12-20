begin;

-- Decode only original valid URI unreserved ASCII triplets in one pass;
-- malformed, doubly-encoded, and reserved escapes stay literal and cannot
-- synthesize new escapes or manufacture a managed route or key.
create function admin_trash_private.decode_media_unreserved(p_value text) returns text
language plpgsql immutable strict set search_path = '' as $$
declare
  parts text[];
  part text;
  hex text;
  byte_value integer;
  i integer;
begin
  if pg_catalog.strpos(p_value, '%') = 0 then return p_value; end if;
  parts := pg_catalog.string_to_array(p_value, '%');
  for i in 2 .. pg_catalog.cardinality(parts) loop
    part := parts[i];
    hex := pg_catalog.substr(part, 1, 2);
    if hex collate pg_catalog."C" ~ '^[0-9A-Fa-f]{2}$' then
      byte_value := pg_catalog.get_byte(pg_catalog.decode(hex, 'hex'), 0);
      if byte_value between 48 and 57 or byte_value between 65 and 90
        or byte_value between 97 and 122 or byte_value in (45, 46, 95, 126) then
        parts[i] := pg_catalog.chr(byte_value) || pg_catalog.substr(part, 3);
        continue;
      end if;
    end if;
    parts[i] := '%' || part;
  end loop;
  return pg_catalog.array_to_string(parts, '');
end;
$$;

-- Recognize the app's public Storage route and generated keys. Keep URL
-- normalization separate from stored content and from private bucket paths.
create function admin_trash_private.managed_media_key(p_ref text, p_origin text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  url_parts text[];
  origin_parts text[];
  url_host text;
  url_port text;
  origin_port text;
  url_path text;
  segments text[] := array[]::text[];
  segment text;
  dot_segment text;
  bucket_sep integer;
  public_route constant text := '/storage/v1/object/public/';
begin
  origin_parts := pg_catalog.regexp_match(p_origin, '^(https?)://([a-z0-9.-]+)(?::([0-9]+))?$', 'i');
  if p_ref is null or (p_origin is not null and origin_parts is null) then return null; end if;

  -- Query and fragment do not identify the object. HTTP(S) URL parsers
  -- treat literal backslashes as slashes before the query or fragment
  -- and ignore empty userinfo (@ or :@) while keeping credentials distinct.
  url_path := pg_catalog.translate(pg_catalog.split_part(pg_catalog.split_part(p_ref, '#', 1), '?', 1),
    pg_catalog.chr(92), '/');
  url_parts := pg_catalog.regexp_match(url_path collate pg_catalog."C",
    '^(https?)://+(?::?@)?([a-z0-9.%\-]+)(?::([0-9]*))?(/[^[:cntrl:][:space:]]*)$', 'i');
  if url_parts is null
      or pg_catalog.length(url_parts[2]) > coalesce(pg_catalog.length(origin_parts[2]), 255) * 3 then
    return null;
  end if;
  url_host := pg_catalog.lower(admin_trash_private.decode_media_unreserved(url_parts[2]) collate pg_catalog."C");
  if url_host collate pg_catalog."C" !~ '^[a-z0-9.-]+$' or (origin_parts is not null and (
    pg_catalog.lower(url_parts[1] collate pg_catalog."C") <> pg_catalog.lower(origin_parts[1] collate pg_catalog."C")
    or url_host collate pg_catalog."C" <> pg_catalog.lower(origin_parts[2] collate pg_catalog."C"))) then
    return null;
  end if;
  url_port := case when nullif(url_parts[3], '') is not null
    then coalesce(nullif(pg_catalog.ltrim(url_parts[3], '0'), ''), '0') end;
  origin_port := case when origin_parts[3] is not null
    then coalesce(nullif(pg_catalog.ltrim(origin_parts[3], '0'), ''), '0') end;
  if origin_parts is not null and coalesce(url_port, case pg_catalog.lower(url_parts[1]) when 'https' then '443' else '80' end)
      <> coalesce(origin_port, case pg_catalog.lower(origin_parts[1]) when 'https' then '443' else '80' end) then
    return null;
  end if;

  url_path := url_parts[4];
  if pg_catalog.strpos(url_path, '/.') > 0 or url_path ~* '%2e' then
    -- Remove dot segments before matching the route, including the
    -- percent-encoded dots recognized by the HTTP(S) URL parser.
    if url_path ~* '/(?:\.|%2e){1,2}$' then url_path := url_path || '/'; end if;
    foreach segment in array pg_catalog.string_to_array(pg_catalog.substr(url_path, 2), '/') loop
      dot_segment := pg_catalog.regexp_replace(segment, '%2e', '.', 'gi');
      if dot_segment = '..' then
        segments := coalesce(segments[1:pg_catalog.cardinality(segments) - 1], array[]::text[]);
      elsif dot_segment <> '.' then
        segments := pg_catalog.array_append(segments, segment);
      end if;
    end loop;
    url_path := '/' || pg_catalog.array_to_string(segments, '/');
  end if;

  if not pg_catalog.starts_with(url_path, public_route) then return null; end if;
  url_path := pg_catalog.substr(url_path, pg_catalog.length(public_route) + 1);
  bucket_sep := pg_catalog.strpos(url_path, '/');
  if bucket_sep < 19 or bucket_sep > 55 then return null; end if;
  if admin_trash_private.decode_media_unreserved(pg_catalog.substr(url_path, 1, bucket_sep - 1))
      collate pg_catalog."C" <> 'admin-public-media' then
    return null;
  end if;
  url_path := pg_catalog.substr(url_path, bucket_sep + 1);
  if pg_catalog.length(url_path) < 47 or pg_catalog.length(url_path) > 148 then
    return null;
  end if;
  url_path := admin_trash_private.decode_media_unreserved(url_path);
  -- Match the uploader and worker allowlist exactly. Do not decode
  -- ambiguous separators, fold key case, or collapse repeated slashes.
  if url_path collate pg_catalog."C" ~ '^(events|payments)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$' then
    return url_path;
  end if;
  return null;
end;
$$;

create function admin_trash_private.object_matches(p_object jsonb, p_origin text, p_ref text) returns boolean
language sql immutable set search_path = '' as $$
  select case when p_object ->> 'bucket' = 'admin-public-media'
    then p_origin is not null and admin_trash_private.managed_media_key(p_ref, p_origin) = p_object ->> 'path'
    else p_ref = admin_trash_private.object_reference(p_object, p_origin) end
$$;

create or replace function admin_trash_private.live_object(p_object jsonb, p_origin text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.admin_hard_delete_media_refs ref
      where admin_trash_private.object_matches(p_object, p_origin, ref.path)
  ) or case p_object ->> 'bucket'
    when 'admin-public-media' then exists (
      select 1 from public.council_payables payable
      cross join lateral public.admin_payable_media_paths(payable.config) path
      where admin_trash_private.object_matches(p_object, p_origin, path)
    ) or exists (
      select 1 from public.council_payment_submissions
      where admin_trash_private.object_matches(p_object, p_origin, data -> 'method' ->> 'qrUrl')
    )
    when 'council-payment-proofs' then exists (
      select 1 from public.council_payment_submissions where data ->> 'proofPath' = p_object ->> 'path'
    )
    when 'event-attendance-excuses' then exists (
      select 1 from public.event_attendance_excuses where data -> 'attachment' ->> 'key' = p_object ->> 'path'
    )
    else false end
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
    if donor.status = 'purging' then continue; end if;
    transferred := transferred || (
      select coalesce(pg_catalog.jsonb_agg(object || pg_catalog.jsonb_build_object('source_trash_id', donor.id)), '[]')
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

-- All deletion entry points finalize here, after their row changes and
-- candidate collection. Keep the snapshot and per-kind bucket allowlists
-- in the original serializer; only pass through unshared managed objects.
alter function admin_trash_private.finish_capture(uuid, text, jsonb) rename to write_capture;

create function admin_trash_private.finish_capture(p_id uuid, p_kind text, p_paths jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  origin text := pg_catalog.rtrim(coalesce(nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb
    ->> 'x-admin-storage-origin', ''), '/');
  selected_paths jsonb;
begin
  -- With no configured origin, recognize the URL shape only to refuse
  -- deletion. Never use an unscoped key to select or match an object.
  if origin !~ '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' and exists (
    select 1 from pg_catalog.jsonb_array_elements_text(p_paths) reference
    where admin_trash_private.managed_media_key(reference, null) is not null
  ) then
    raise exception 'Storage origin is missing or invalid. The item was not deleted.' using errcode = 'PT422';
  end if;

  select coalesce(pg_catalog.jsonb_agg(case when key is null then reference
    else origin || '/storage/v1/object/public/admin-public-media/' || key end), '[]')
    into selected_paths
  from pg_catalog.jsonb_array_elements_text(p_paths) raw(reference)
  cross join lateral (select admin_trash_private.managed_media_key(reference, origin) as key) resolved
  where key is null or (
    not admin_trash_private.live_object(pg_catalog.jsonb_build_object('bucket', 'admin-public-media', 'path', key), origin)
    and (p_kind not in ('payable', 'term') or not exists (
      select 1 from public.council_payment_audit
      cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
      cross join lateral public.admin_payable_media_paths(snapshots.config) as ref
      where admin_trash_private.managed_media_key(ref, origin) = key
    ))
  );
  perform admin_trash_private.write_capture(p_id, p_kind, selected_paths);
end;
$$;

revoke all on function admin_trash_private.decode_media_unreserved(text),
  admin_trash_private.managed_media_key(text, text),
  admin_trash_private.object_matches(jsonb, text, text),
  admin_trash_private.finish_capture(uuid, text, jsonb)
from public, anon, authenticated, service_role;

commit;
