-- Deploy after 20261224020000 and before the corresponding writers. Replacing
-- the trigger function preserves its restricted ACL and the create triggers.
begin;

create or replace function public.guard_current_term_create()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  decision_date date;
  current_term_id text;
begin
  -- Historical imports and Trash restores omit this server-supplied header.
  if not (headers ? 'x-admin-current-term') then
    return new;
  end if;

  -- Match admin_manage_term, including a wait spanning Manila midnight.
  perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
  decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
  select id into current_term_id from public.academic_terms
  where council_id = 'fte-ssc' and publication_status = 'published'
    and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
  order by is_current desc, starts_on desc, id desc limit 1;
  if current_term_id is null or new.term_id is distinct from current_term_id
    or new.term_id is distinct from (headers ->> 'x-admin-current-term') then
    raise exception using errcode = 'PT409', message = 'creation_term_changed';
  end if;

  -- Attachments have no council_id. Their composite foreign keys bind the
  -- project or meeting to the exact term checked above.
  if tg_table_name <> 'council_document_attachments' then
    if new.council_id is distinct from 'fte-ssc' then
      raise exception using errcode = 'PT409', message = 'creation_term_changed';
    end if;
  end if;
  return new;
end;
$$;

create trigger expenses_guard_current_term_publish before update of status on public.expenses
  for each row when (old.status = 'Approved' and new.status = 'Published')
  execute function public.guard_current_term_create();
create trigger official_records_guard_current_term_publish before update of status on public.official_records
  for each row when (old.status in ('Draft', 'Needs review') and new.status = 'Published')
  execute function public.guard_current_term_create();
create trigger finance_documents_guard_current_term_publish before update of status on public.finance_documents
  for each row when (old.status = 'Draft' and new.status = 'Published')
  execute function public.guard_current_term_create();
create trigger attachments_guard_current_term_publish before update of is_public on public.council_document_attachments
  for each row when (old.is_public = false and new.is_public = true)
  execute function public.guard_current_term_create();
create trigger finance_documents_guard_current_term_upload before insert on public.finance_documents
  for each row when (new.upload_bytes is not null)
  execute function public.guard_current_term_create();
create trigger attachments_guard_current_term_upload before insert on public.council_document_attachments
  for each row execute function public.guard_current_term_create();

commit;
