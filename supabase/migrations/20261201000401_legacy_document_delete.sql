begin;

-- Match JavaScript String.trim() in the sandbox and public document preview.
create or replace function public.legacy_project_document_normalize_path(p_path text)
returns text language sql immutable strict set search_path = '' as $$
  select nullif(btrim(p_path, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'), '');
$$;
revoke all on function public.legacy_project_document_normalize_path(text)
  from public, anon, authenticated, service_role;

create or replace function public.legacy_project_document_competing_paths(
  p_term_id text,
  p_id text,
  p_excluded_catalog text
) returns text[]
language sql set search_path = '' as $$
  select array(
    with finance_match as (
      select file_path from public.finance_documents
        where council_id = 'fte-ssc' and term_id = p_term_id and id = p_id
          and p_excluded_catalog is distinct from 'finance_documents' for share
    ), report_match as (
      select file_path from public.reports
        where council_id = 'fte-ssc' and term_id = p_term_id and id = p_id
          and p_excluded_catalog is distinct from 'reports' for share
    ), record_match as (
      select file_path from public.official_records
        where council_id = 'fte-ssc' and term_id = p_term_id and id = p_id
          and p_excluded_catalog is distinct from 'official_records' for share
    ), expense_match as (
      select file_path from public.expenses
        where council_id = 'fte-ssc' and term_id = p_term_id and receipt = p_id
          and p_excluded_catalog is distinct from 'expenses' for share
    )
    select public.legacy_project_document_normalize_path(other.file_path) from (
      select file_path from finance_match
      union all
      select file_path from report_match
      union all
      select file_path from record_match
      union all
      select file_path from expense_match
    ) other
  );
$$;
revoke all on function public.legacy_project_document_competing_paths(text, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.legacy_project_document_matches(
  p_document jsonb,
  p_id text,
  p_path text,
  p_competing_paths text[],
  p_exact_path boolean
) returns boolean
language sql immutable set search_path = '' as $$
  -- A URL-less link can match by ID when no competing catalog owns the ID.
  select coalesce(p_document -> 'id' = to_jsonb(p_id), false)
    and coalesce(jsonb_typeof(p_document -> 'filePath'), 'null') in ('string', 'null')
    and (not p_exact_path or link.path is not distinct from target.path)
    and (link.path is null or link.path is not distinct from target.path)
    and not exists (select 1 from unnest(p_competing_paths) as competitor(path)
      where competitor.path is null or link.path is null or competitor.path = link.path)
  from (values (public.legacy_project_document_normalize_path(p_document ->> 'filePath'))) link(path)
  cross join (values (public.legacy_project_document_normalize_path(p_path))) target(path);
$$;
revoke all on function public.legacy_project_document_matches(jsonb, text, text, text[], boolean)
  from public, anon, authenticated, service_role;

create or replace function public.prune_legacy_project_document_links(
  p_term_id text,
  p_id text,
  p_path text,
  p_exact_path boolean
) returns boolean
language plpgsql set search_path = '' as $$
declare
  competing_paths text[] := public.legacy_project_document_competing_paths(p_term_id, p_id, null);
begin
  with linked_projects as (
    select id, details from public.projects
      where council_id = 'fte-ssc' and term_id = p_term_id
        and jsonb_typeof(details -> 'documents') = 'array'
        and details -> 'documents' @> jsonb_build_array(jsonb_build_object('id', p_id))
      order by id for update
  ), pruned_projects as (
    select project.id, jsonb_set(project.details, '{documents}', (
      select coalesce(jsonb_agg(document.item order by document.position), '[]'::jsonb)
        from jsonb_array_elements(project.details -> 'documents')
          with ordinality as document(item, position)
        where not public.legacy_project_document_matches(
          document.item, p_id, p_path, competing_paths, p_exact_path)
    )) as details
    from linked_projects project
  )
  update public.projects project set details = pruned.details
    from pruned_projects pruned
    where project.id = pruned.id and project.term_id = p_term_id
      and project.council_id = 'fte-ssc' and project.details is distinct from pruned.details;
  return found;
end;
$$;
revoke all on function public.prune_legacy_project_document_links(text, text, text, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.admin_delete_legacy_document(
  p_section text,
  p_term_id text,
  p_id text,
  p_title text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  reason text;
  decision_date date;
  current_term_id text;
  target_path text;
begin
  if p_section is null or p_section not in ('finances', 'records')
    or p_term_id is null or p_term_id !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_id is null or p_id !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_title is null or char_length(p_title) not between 1 and 2048 then
    raise exception 'Choose a document entry.' using errcode = 'PT422';
  end if;

  begin
    reason := btrim(convert_from(decode(headers ->> 'x-admin-reason-b64', 'base64'), 'UTF8'));
  exception when others then
    reason := null;
  end;
  if nullif(btrim(headers ->> 'x-admin-actor'), '') is null
    or reason is null or char_length(reason) not between 10 and 500 or reason ~ '[[:cntrl:]]' then
    raise exception 'An administrator and deletion reason are required.' using errcode = 'PT422';
  end if;

  -- Match admin_manage_term's flag-first, Manila-date fallback after taking
  -- its lifecycle lock. Lock the term row against new foreign-key references.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id
    from public.academic_terms
    where council_id = 'fte-ssc' and publication_status = 'published'
      and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
    order by is_current desc, starts_on desc, id desc
    limit 1 for update;
  if current_term_id is null or p_term_id <> current_term_id then
    return jsonb_build_object('status', 'term_changed');
  end if;

  if p_section = 'finances' then
    delete from public.finance_documents
      where council_id = 'fte-ssc' and term_id = current_term_id
        and id = p_id and title = p_title and upload_bytes is null
      returning file_path into target_path;
  else
    delete from public.reports
      where council_id = 'fte-ssc' and term_id = current_term_id
        and id = p_id and title = p_title
      returning file_path into target_path;
  end if;
  if not found then
    return jsonb_build_object('status', 'entry_changed');
  end if;

  -- Existing row triggers audit the delete and project edits with the request headers.
  return jsonb_build_object('status', 'deleted', 'projectsChanged',
    public.prune_legacy_project_document_links(current_term_id, p_id, target_path, false));
end;
$$;
revoke all on function public.admin_delete_legacy_document(text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_delete_legacy_document(text, text, text, text) to service_role;

-- Repair orphaned project references from older row-only deletions. Match the
-- audited ID and URL, or the established /documents/<record-id>.pdf link when
-- an official record had no catalog URL. Skip recreated entries.
do $$
declare
  document record;
  previous_headers text := coalesce(current_setting('request.headers', true), '');
begin
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  perform set_config('request.headers', jsonb_build_object(
    'x-admin-actor', 'migration:legacy-document-links',
    'x-admin-reason-b64', encode(convert_to('Remove links to previously deleted catalog entries.', 'UTF8'), 'base64')
  )::text, true);

  for document in
    with deletions as (
      select audit.entity_type, audit.entity_id as id,
        audit."before" ->> 'term_id' as term_id,
        coalesce(public.legacy_project_document_normalize_path(audit."before" ->> 'file_path'),
          case when audit.entity_type = 'official_records'
            and audit.entity_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
            then '/documents/' || audit.entity_id || '.pdf' end) as path
      from public.admin_audit_log audit
      where (audit.entity_type, audit.action) in (
          ('finance_documents', 'finance_documents.delete'), ('reports', 'reports.delete'),
          ('official_records', 'official_records.delete'))
        and audit."before" ->> 'council_id' = 'fte-ssc'
        and audit."before" ->> 'id' = audit.entity_id
        and audit."before" ->> 'upload_bytes' is null
    )
    select distinct deletion.term_id, deletion.id, deletion.path
    from deletions deletion
    where deletion.path is not null and (case deletion.entity_type
      when 'finance_documents' then not exists (
        select 1 from public.finance_documents finance
          where finance.council_id = 'fte-ssc' and finance.term_id = deletion.term_id
            and finance.id = deletion.id
      ) when 'reports' then not exists (
        select 1 from public.reports report
          where report.council_id = 'fte-ssc' and report.term_id = deletion.term_id
            and report.id = deletion.id
      ) else not exists (
        select 1 from public.official_records record
          where record.council_id = 'fte-ssc' and record.term_id = deletion.term_id
            and record.id = deletion.id
      ) end)
      and exists (
        select 1 from public.projects project
        where project.council_id = 'fte-ssc' and project.term_id = deletion.term_id
          and project.details -> 'documents' @> jsonb_build_array(jsonb_build_object('id', deletion.id))
          and exists (
            select 1 from jsonb_array_elements(case
              when jsonb_typeof(project.details -> 'documents') = 'array'
                then project.details -> 'documents' else '[]'::jsonb end) link(document)
              where public.legacy_project_document_matches(
                link.document, deletion.id, deletion.path, array[]::text[], true)
          )
      )
    order by deletion.term_id, deletion.id, deletion.path
  loop
    perform public.prune_legacy_project_document_links(
      document.term_id, document.id, document.path, true);
  end loop;
  perform set_config('request.headers', previous_headers, true);
end;
$$;

notify pgrst, 'reload schema';

commit;
