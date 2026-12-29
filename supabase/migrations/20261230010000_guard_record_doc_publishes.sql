-- Deploy after 20261224040000_guard_creation_roll.sql and before writers that
-- send x-admin-current-term on official-record and document publication PATCHes.
begin;

create trigger official_records_guard_current_term_publish
  before update of status on public.official_records
  for each row when (old.status in ('Draft', 'Needs review') and new.status = 'Published')
  execute function public.guard_current_term_create();

create trigger finance_documents_guard_current_term_publish
  before update of status on public.finance_documents
  for each row when (old.status = 'Draft' and new.status = 'Published')
  execute function public.guard_current_term_create();

create trigger attachments_guard_current_term_publish
  before update of is_public on public.council_document_attachments
  for each row when (old.is_public = false and new.is_public = true)
  execute function public.guard_current_term_create();

commit;
