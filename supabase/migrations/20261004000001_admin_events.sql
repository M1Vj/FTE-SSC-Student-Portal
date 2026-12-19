-- Events and their ordered images are one versioned, audited write unit.
-- Existing event rows stay public; newly inserted rows start as drafts.
begin;
alter table public.events add column if not exists published boolean not null default true;
alter table public.events alter column published set default false;
alter table public.events add column if not exists updated_at timestamptz not null default now();
drop trigger if exists events_touch_updated_at on public.events;
create trigger events_touch_updated_at before update on public.events
  for each row execute function public.touch_updated_at();

create table if not exists public.event_images (
  event_id text not null references public.events(id) on delete cascade,
  position integer not null check (position between 0 and 11),
  src text not null check (char_length(src) between 1 and 2048),
  alt text not null check (char_length(btrim(alt)) between 1 and 300),
  caption text not null default '' check (char_length(caption) <= 500),
  is_cover boolean not null default false,
  primary key (event_id, position)
);
create unique index if not exists event_images_one_cover on public.event_images(event_id) where is_cover;

insert into public.event_images(event_id, position, src, alt, is_cover)
select id, 0, cover, left(coalesce(nullif(btrim(image_description), ''), title), 300), true
from public.events e where cover <> '' and not exists (select 1 from public.event_images i where i.event_id = e.id)
on conflict do nothing;

alter table public.event_images enable row level security;
revoke all on public.event_images from public, anon, authenticated, service_role;
grant select on public.event_images to anon, authenticated;
grant select, insert, update, delete on public.event_images to service_role;
grant select, insert, update, delete on public.events to service_role;
drop policy if exists public_read_published_events on public.events;
create policy public_read_published_events on public.events for select to anon, authenticated using (
  published and exists (select 1 from public.academic_terms t where t.id = events.term_id and t.publication_status = 'published')
);
drop policy if exists public_read_published_event_images on public.event_images;
create policy public_read_published_event_images on public.event_images for select to anon, authenticated using (
  exists (select 1 from public.events e where e.id = event_images.event_id and e.published)
);

-- The position check plus the composite key also caps every event at 12 images.
-- Lock the parent for direct image writes so cover validation and versions
-- remain correct even when different connections change different positions.
create or replace function public.lock_event_image_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and NEW.event_id <> OLD.event_id then
    raise exception 'An image cannot be moved between events' using errcode = '23514';
  end if;
  perform 1 from public.events where id = coalesce(NEW.event_id, OLD.event_id) for update;
  return coalesce(NEW, OLD);
end;
$$;
drop trigger if exists event_images_lock_parent on public.event_images;
create trigger event_images_lock_parent before insert or update or delete on public.event_images
  for each row execute function public.lock_event_image_parent();

create or replace function public.touch_event_image_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.events set updated_at = clock_timestamp() where id = coalesce(NEW.event_id, OLD.event_id);
  return coalesce(NEW, OLD);
end;
$$;
drop trigger if exists event_images_touch_parent on public.event_images;
create trigger event_images_touch_parent after insert or update or delete on public.event_images
  for each row execute function public.touch_event_image_parent();

create or replace function public.check_event_cover() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare target text; total integer; covers integer;
begin
  target := coalesce(NEW.event_id, OLD.event_id);
  select count(*), count(*) filter (where is_cover) into total, covers from public.event_images where event_id = target;
  if total > 0 and covers <> 1 then raise exception 'Choose exactly one cover image' using errcode = '23514'; end if;
  return null;
end;
$$;
drop trigger if exists event_images_check_cover on public.event_images;
create constraint trigger event_images_check_cover after insert or update or delete on public.event_images
  deferrable initially deferred for each row execute function public.check_event_cover();

create or replace function public.admin_event_snapshot(p_id text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(e) || jsonb_build_object('event_images', coalesce((
    select jsonb_agg(to_jsonb(i) order by i.position) from public.event_images i where i.event_id = e.id
  ), '[]'::jsonb)) from public.events e where e.id = p_id and e.council_id = 'fte-ssc';
$$;

-- This RPC never re-reads a version on the caller's behalf. The parent lock,
-- metadata, replacement images and audit insert commit or roll back together.
create or replace function public.admin_mutate_event(
  p_operation text, p_id text, p_expected_updated_at timestamptz default null, p_payload jsonb default '{}'::jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_event public.events; before_value jsonb; after_value jsonb;
  request_headers jsonb; reason_value text; operation_label text; cover_value jsonb;
begin
  request_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  begin
    reason_value := nullif(btrim(convert_from(decode(request_headers ->> 'x-admin-reason-b64', 'base64'), 'UTF8')), '');
  exception when others then reason_value := null;
  end;
  if reason_value is not null and char_length(reason_value) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Keep the reason to 500 characters or fewer.');
  end if;
  if p_operation not in ('create', 'update', 'publish', 'unpublish', 'delete') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Unknown event action.');
  end if;
  if p_operation <> 'create' then
    if p_expected_updated_at is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'This item changed. Reload and review before saving.');
    end if;
    select * into current_event from public.events where id = p_id and council_id = 'fte-ssc' for update;
    if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Event was not found.'); end if;
    if current_event.updated_at <> p_expected_updated_at then
      return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'Someone changed this item. Reload and review.');
    end if;
    before_value := public.admin_event_snapshot(p_id);
    if p_operation = 'update' and current_event.published then
      if not coalesce((select allow_corrections from public.admin_settings where council_id = 'fte-ssc'), false) then
        return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Enable corrections before changing a published event.');
      end if;
      if coalesce(char_length(reason_value), 0) < 10 then
        return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Explain the correction in at least 10 characters.');
      end if;
    end if;
    if p_operation in ('unpublish', 'delete') and coalesce(char_length(reason_value), 0) < 10 then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Give a reason of at least 10 characters.');
    end if;
    if p_operation = 'delete' and current_event.published then
      return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'Unpublish this event before deleting it.');
    end if;
    if (p_operation = 'publish' and current_event.published) or (p_operation = 'unpublish' and not current_event.published) then
      return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'The event already has this publication status.');
    end if;
  end if;
  if p_operation in ('create', 'update', 'publish') and not exists (
    select 1 from public.academic_terms t
    where t.id = case when p_operation='create' then p_payload ->> 'termId' else current_event.term_id end
      and coalesce((p_payload ->> 'date')::date, current_event.event_date) between t.starts_on and t.ends_on
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Choose a date within this term.');
  end if;
  if p_operation = 'create' then
    if not exists (select 1 from public.academic_terms where id = p_payload ->> 'termId' and council_id = 'fte-ssc') then
      return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Choose an existing term.');
    end if;
    insert into public.events(id, council_id, term_id, slug, title, event_date, location, summary, article, published)
    values (p_id, 'fte-ssc', p_payload ->> 'termId', p_payload ->> 'slug', p_payload ->> 'title', (p_payload ->> 'date')::date, p_payload ->> 'location', p_payload ->> 'summary', p_payload -> 'article', false);
  elsif p_operation = 'update' then
    update public.events set
      slug = coalesce(p_payload ->> 'slug', slug), title = coalesce(p_payload ->> 'title', title),
      event_date = coalesce((p_payload ->> 'date')::date, event_date), location = coalesce(p_payload ->> 'location', location),
      summary = coalesce(p_payload ->> 'summary', summary), article = coalesce(p_payload -> 'article', article)
    where id = p_id;
  elsif p_operation in ('publish', 'unpublish') then
    update public.events set published = (p_operation = 'publish') where id = p_id;
  else delete from public.events where id = p_id;
  end if;
  if p_operation in ('create', 'update') and p_payload ? 'images' then
    if jsonb_typeof(p_payload -> 'images') <> 'array' or jsonb_array_length(p_payload -> 'images') > 12 then
      raise exception 'Use up to 12 images' using errcode = '23514';
    end if;
    delete from public.event_images where event_id = p_id;
    insert into public.event_images(event_id, position, src, alt, caption, is_cover)
    select p_id, (n - 1)::integer, image ->> 'src', image ->> 'alt', coalesce(image ->> 'caption', ''), (image ->> 'isCover')::boolean
    from jsonb_array_elements(p_payload -> 'images') with ordinality as images(image, n);
    if exists (select 1 from public.event_images where event_id = p_id) and (select count(*) from public.event_images where event_id = p_id and is_cover) <> 1 then
      raise exception 'Choose exactly one cover image' using errcode = '23514';
    end if;
    select to_jsonb(i) into cover_value from public.event_images i where event_id = p_id and is_cover;
    update public.events set cover = coalesce(cover_value ->> 'src', ''), image_description = coalesce(cover_value ->> 'alt', '') where id = p_id;
  end if;
  after_value := public.admin_event_snapshot(p_id);
  operation_label := case when p_operation = 'update' and current_event.published then 'correct' else p_operation end;
  insert into public.admin_audit_log(actor, action, entity_type, entity_id, "before", "after", request_id, reason)
  values (coalesce(nullif(btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text), 'event.' || operation_label, 'event', p_id, before_value, after_value, nullif(btrim(request_headers ->> 'x-request-id'), ''), reason_value);
  return jsonb_build_object('ok', true, 'event', after_value, 'id', p_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'That web address is already in use in this term.');
end;
$$;

revoke all on function public.admin_mutate_event(text, text, timestamptz, jsonb), public.admin_event_snapshot(text),
  public.lock_event_image_parent(), public.touch_event_image_parent(), public.check_event_cover() from public, anon, authenticated, service_role;
grant execute on function public.admin_mutate_event(text, text, timestamptz, jsonb), public.admin_event_snapshot(text),
  public.lock_event_image_parent(), public.touch_event_image_parent(), public.check_event_cover() to service_role;
commit;
