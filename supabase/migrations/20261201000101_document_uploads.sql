begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('council-documents', 'council-documents', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.finance_documents
  add column if not exists upload_bytes integer check (upload_bytes between 1 and 10485760),
  add column if not exists upload_removing boolean not null default false;

drop policy if exists public_read_published_finance_documents on public.finance_documents;
create policy public_read_published_finance_documents on public.finance_documents
  for select to anon, authenticated using (
    upload_bytes is null and status = 'Published' and exists (
      select 1 from public.academic_terms t
      where t.id = finance_documents.term_id and t.publication_status = 'published'
    )
  );

create unique index if not exists projects_id_document_term_idx on public.projects (id, term_id);

create table if not exists public.council_document_attachments (
  id uuid primary key,
  term_id text not null references public.academic_terms(id) on delete cascade,
  project_id text,
  meeting_id text,
  name text not null check (char_length(name) between 1 and 180),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null check (bytes between 1 and 10485760),
  is_public boolean not null default false,
  removing boolean not null default false,
  created_at timestamptz not null default now(),
  check (num_nonnulls(project_id, meeting_id) = 1),
  foreign key (project_id, term_id) references public.projects(id, term_id) on delete cascade,
  foreign key (meeting_id, term_id) references public.meetings(id, term_id) on delete cascade
);

create index if not exists council_document_attachments_parent_idx
  on public.council_document_attachments (term_id, project_id, meeting_id, created_at);
alter table public.council_document_attachments
  add column if not exists first_published_at timestamptz;
alter table public.finance_documents
  add column if not exists first_published_at timestamptz;

drop trigger if exists council_document_first_published on public.council_document_attachments;
drop trigger if exists finance_document_first_published on public.finance_documents;

with history as (
  select snapshot ->> 'id' as id, snapshot ->> 'term_id' as term_id,
    min(a.occurred_at) as published_at
  from public.admin_audit_log a
  cross join lateral (values (a."before"), (a."after")) sides(snapshot)
  where a.action in ('document.insert', 'document.update')
    and snapshot ->> 'is_public' = 'true'
  group by 1, 2
)
update public.council_document_attachments d set first_published_at = h.published_at
  from history h where d.id::text = h.id and d.term_id = h.term_id and d.first_published_at is null;

with history as (
  select snapshot ->> 'id' as id, snapshot ->> 'term_id' as term_id,
    min(a.occurred_at) as published_at
  from public.admin_audit_log a
  cross join lateral (values (a."before"), (a."after")) sides(snapshot)
  where a.action in ('document.insert', 'document.update') and a.entity_type = 'finance_documents'
    and snapshot ->> 'status' = 'Published' and snapshot ->> 'upload_bytes' is not null
  group by 1, 2
)
update public.finance_documents d set first_published_at = h.published_at
  from history h where d.id = h.id and d.term_id = h.term_id
    and d.upload_bytes is not null and d.first_published_at is null;

update public.council_document_attachments
  set first_published_at = statement_timestamp()
  where is_public and first_published_at is null;
update public.finance_documents
  set first_published_at = statement_timestamp()
  where status = 'Published' and upload_bytes is not null and first_published_at is null;
alter table public.council_document_attachments enable row level security;
revoke all on public.council_document_attachments from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.council_document_attachments to service_role;

create table if not exists public.council_document_upload_staging (
  id uuid primary key,
  scope_key text not null,
  total_bytes integer not null check (total_bytes between 4194305 and 10485760),
  payload bytea not null check (octet_length(payload) <= total_bytes),
  expires_at timestamptz not null
);
create index if not exists council_document_upload_staging_expiry_idx
  on public.council_document_upload_staging (expires_at);
alter table public.council_document_upload_staging enable row level security;
revoke all on public.council_document_upload_staging from public, anon, authenticated, service_role;

create or replace function public.stage_document_chunk(
  p_id uuid, p_scope text, p_size integer, p_index integer, p_base64 text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  part bytea;
  complete bytea;
  chunk_size constant integer := 4194304;
  offset_bytes integer;
begin
  if p_id is null or coalesce(p_scope, '') !~ '^[0-9a-f]{64}$'
    or p_size is null or p_size not between 4194305 and 10485760
    or p_index is null or p_index not between 0 and 2
    or p_base64 is null or length(p_base64) > 5592408 then
    raise exception 'Invalid document part.' using errcode = 'PT400';
  end if;
  part := decode(p_base64, 'base64');
  offset_bytes := chunk_size * p_index;
  if offset_bytes >= p_size or octet_length(part) <> least(chunk_size, p_size - offset_bytes) then
    raise exception 'Invalid document part size.' using errcode = 'PT400';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  delete from public.council_document_upload_staging where expires_at <= statement_timestamp();
  if p_index = 0 then
    insert into public.council_document_upload_staging as staging
      (id, scope_key, total_bytes, payload, expires_at)
      values (p_id, p_scope, p_size, part, statement_timestamp() + interval '10 minutes')
      on conflict (id) do update set payload = excluded.payload, expires_at = excluded.expires_at
        where staging.scope_key = p_scope and staging.total_bytes = p_size;
    if not found then raise exception 'Upload scope changed.' using errcode = 'PT409'; end if;
    return null;
  end if;
  update public.council_document_upload_staging
    set payload = payload || part
    where id = p_id and scope_key = p_scope and total_bytes = p_size
      and octet_length(payload) = offset_bytes
    returning payload into complete;
  if not found then raise exception 'Upload is incomplete.' using errcode = 'PT409'; end if;
  if octet_length(complete) < p_size then return null; end if;
  delete from public.council_document_upload_staging where id = p_id;
  return encode(complete, 'base64');
end;
$$;
revoke all on function public.stage_document_chunk(uuid, text, integer, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.stage_document_chunk(uuid, text, integer, integer, text)
  to service_role;

create or replace function public.audit_uploaded_document()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  doc jsonb := coalesce(new_row, old_row);
  context jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
begin
  if tg_table_name = 'finance_documents' and doc ->> 'upload_bytes' is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and coalesce(old_row ->> 'is_public', old_row ->> 'status')
    is not distinct from coalesce(new_row ->> 'is_public', new_row ->> 'status') then
    return null;
  end if;
  insert into public.admin_audit_log (actor, action, entity_type, entity_id, "before", "after", request_id, reason)
  values (coalesce(nullif(context ->> 'x-admin-actor', ''), session_user::text),
    'document.' || lower(tg_op),
    case when doc ->> 'project_id' is not null then 'projects'
         when doc ->> 'meeting_id' is not null then 'meetings' else 'finance_documents' end,
    coalesce(doc ->> 'project_id', doc ->> 'meeting_id', doc ->> 'term_id'),
    old_row, new_row, nullif(context ->> 'x-request-id', ''),
    convert_from(decode(nullif(context ->> 'x-admin-reason-b64', ''), 'base64'), 'UTF8'));
  return null;
end;
$$;
revoke all on function public.audit_uploaded_document() from public, anon, authenticated, service_role;

drop trigger if exists council_document_attachment_audit on public.council_document_attachments;
create trigger council_document_attachment_audit after insert or update or delete
  on public.council_document_attachments for each row execute function public.audit_uploaded_document();

drop trigger if exists finance_upload_audit on public.finance_documents;
create trigger finance_upload_audit after insert or update or delete
  on public.finance_documents for each row execute function public.audit_uploaded_document();

create or replace function public.stamp_document_first_published()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.first_published_at := case when tg_op = 'UPDATE' then old.first_published_at end;
  if new.first_published_at is null then
    if tg_table_name = 'finance_documents' then
      if new.status = 'Published' and new.upload_bytes is not null then
        new.first_published_at := now();
      end if;
    elsif new.is_public then
      new.first_published_at := now();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_document_first_published() from public, anon, authenticated, service_role;

create trigger council_document_first_published before insert or update
  on public.council_document_attachments for each row execute function public.stamp_document_first_published();

create trigger finance_document_first_published before insert or update
  on public.finance_documents for each row execute function public.stamp_document_first_published();

drop function if exists public.public_uploaded_documents(text, text, text, uuid);
create function public.public_uploaded_documents(
  p_section text, p_term_id text default null, p_parent_id text default null, p_document_id uuid default null
) returns table (id text, name text, mime text, bytes integer, parent_title text, project_details jsonb)
language sql stable security definer set search_path = '' as $$
  with site as (
    select coalesce(
      (select sections from public.site_settings where council_id = 'fte-ssc'),
      '["funds","documents"]'::jsonb
    ) as sections
  )
  select a.id::text, a.name, a.mime, a.bytes, null::text, p.details
    from public.council_document_attachments a
    join public.projects p on p.id = a.project_id and p.term_id = a.term_id
    join public.academic_terms t on t.id = a.term_id and t.council_id = p.council_id
    where p_section = 'projects' and a.is_public and not a.removing
      and t.council_id = 'fte-ssc' and t.publication_status = 'published'
      and p.published and coalesce(p.details_public, p.status = 'Completed')
      and jsonb_typeof(p.details) = 'object'
      and p.details #> '{publicSections,documents}' is distinct from 'false'::jsonb
      and (p_term_id is null or a.term_id = p_term_id)
      and (p_parent_id is null or a.project_id = p_parent_id)
      and (p_document_id is null or a.id = p_document_id)
  union all
  select a.id::text, a.name, a.mime, a.bytes, coalesce(nullif(m.title, ''), m.label), null::jsonb
    from public.council_document_attachments a
    join public.meetings m on m.id = a.meeting_id and m.term_id = a.term_id
    join public.academic_terms t on t.id = a.term_id and t.council_id = m.council_id
    cross join site
    where p_section = 'meetings' and a.is_public and not a.removing
      and t.council_id = 'fte-ssc' and t.publication_status = 'published'
      and m.meeting_date < (now() at time zone 'Asia/Manila')::date
      and jsonb_typeof(site.sections) = 'array' and site.sections ? 'documents'
      and (p_term_id is null or a.term_id = p_term_id)
      and (p_parent_id is null or a.meeting_id = p_parent_id)
      and (p_document_id is null or a.id = p_document_id)
  union all
  select d.id, d.title, d.format, d.upload_bytes, null::text, null::jsonb
    from public.finance_documents d
    join public.academic_terms t on t.id = d.term_id and t.council_id = d.council_id
    cross join site
    where p_section = 'finances' and d.status = 'Published' and d.upload_bytes is not null
      and not d.upload_removing and t.council_id = 'fte-ssc' and t.publication_status = 'published'
      and jsonb_typeof(site.sections) = 'array' and site.sections ? 'funds'
      and (p_term_id is null or d.term_id = p_term_id)
      and (p_parent_id is null or d.term_id = p_parent_id)
      and (p_document_id is null or d.id = p_document_id::text)
  order by 2, 1;
$$;
revoke all on function public.public_uploaded_documents(text, text, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.public_uploaded_documents(text, text, text, uuid) to service_role;

create or replace view public.admin_hard_delete_media_refs
with (security_invoker = true) as
  select 'events' as source, id, term_id, cover as path from public.events
  union all
  select 'events', event.id, event.term_id, image.src
    from public.event_images image join public.events event on event.id = image.event_id
  union all select 'meetings', id, term_id, minutes_file_path from public.meetings
  union all select 'officers', id, term_id, portrait_path from public.officers
  union all select 'expenses', receipt, term_id, file_path from public.expenses
  union all select 'official_records', id, term_id, file_path from public.official_records
  union all select 'finance_documents', id, term_id, file_path from public.finance_documents
  union all select 'reports', id, term_id, file_path from public.reports
  union all
  select 'projects', project.id, project.term_id, photo
    from public.projects project
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(project.details -> 'photos') = 'array'
        then project.details -> 'photos' else '[]'::jsonb end
    ) as photo
  union all
  select 'projects', project.id, project.term_id, document ->> 'filePath'
    from public.projects project
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(project.details -> 'documents') = 'array'
        then project.details -> 'documents' else '[]'::jsonb end
    ) as document
  union all
  select upload.source, upload.parent_id, upload.term_id,
    'council-documents/' || upload.document_id || '.' ||
      case upload.mime
        when 'application/pdf' then 'pdf'
        when 'image/jpeg' then 'jpg'
        when 'image/png' then 'png'
        when 'image/webp' then 'webp'
      end
  from (
    select case when project_id is not null then 'projects' else 'meetings' end as source,
      coalesce(project_id, meeting_id) as parent_id, term_id, id::text as document_id, mime
      from public.council_document_attachments
    union all
    select 'finance_documents', id, term_id, id, format from public.finance_documents
      where upload_bytes is not null and id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  ) as upload;
revoke all on public.admin_hard_delete_media_refs from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
