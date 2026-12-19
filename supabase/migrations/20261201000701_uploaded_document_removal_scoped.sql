begin;

create or replace function public.admin_mark_uploaded_document_removing(
  p_section text,
  p_parent_id text,
  p_term_id text,
  p_document_id uuid,
  p_name text,
  p_mime text,
  p_bytes integer,
  p_is_public boolean,
  p_was_public boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  decision_date date;
  current_term_id text;
begin
  if p_section is null or p_section not in ('projects', 'meetings', 'finances')
    or p_parent_id is null or p_term_id is null or p_document_id is null
    or p_is_public is null or p_was_public is null then
    return 'document_changed';
  end if;

  -- Serialize the approval mark with term lifecycle changes. Storage runs after commit.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id
    from public.academic_terms
    where council_id = 'fte-ssc' and publication_status = 'published'
      and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
    order by is_current desc, starts_on desc, id desc limit 1;
  if current_term_id is distinct from p_term_id then
    return 'term_changed';
  end if;

  -- Match the read snapshot, including the MIME used to derive the storage path.
  -- An already marked row can resume removal when the same snapshot is still valid.
  if p_section = 'finances' then
    update public.finance_documents set upload_removing = true
      where id = p_document_id::text and term_id = p_term_id and p_parent_id = p_term_id
        and council_id = 'fte-ssc' and upload_bytes = p_bytes
        and title = p_name and format = p_mime
        and status = case when p_is_public then 'Published' else 'Draft' end
        and (first_published_at is not null) = p_was_public;
  else
    update public.council_document_attachments set removing = true
      where id = p_document_id and term_id = p_term_id
        and (case when p_section = 'projects' then project_id else meeting_id end) = p_parent_id
        and name = p_name and mime = p_mime and bytes = p_bytes
        and is_public = p_is_public and (first_published_at is not null) = p_was_public;
  end if;

  if found then
    return 'marked';
  end if;
  return 'document_changed';
end;
$$;

revoke all on function public.admin_mark_uploaded_document_removing(text, text, text, uuid, text, text, integer, boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_mark_uploaded_document_removing(text, text, text, uuid, text, text, integer, boolean, boolean)
  to service_role;

notify pgrst, 'reload schema';

commit;
