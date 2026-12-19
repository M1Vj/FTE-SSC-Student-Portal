-- Server-side admin writes reach Postgres through PostgREST with the service-role key.
-- PostgREST exposes request.headers so each audit row can capture request attribution.
-- Admin write requests should include x-admin-actor and x-request-id headers.
-- Row triggers write audit records in the same transaction as each covered change.
-- A failed write therefore cannot commit an audit row without its data change.

create or replace function public.capture_admin_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_headers json;
begin
  begin
    request_headers := current_setting('request.headers', true)::json;
  exception when others then
    request_headers := '{}'::json;
  end;
  request_headers := coalesce(request_headers, '{}'::json);

  insert into public.admin_audit_log (
    actor,
    action,
    entity_type,
    entity_id,
    "before",
    "after",
    request_id
  )
  values (
    coalesce(nullif(btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text),
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    coalesce((to_jsonb(NEW) ->> 'id'), (to_jsonb(OLD) ->> 'id')),
    case when TG_OP in ('UPDATE', 'DELETE') then to_jsonb(OLD) end,
    case when TG_OP in ('INSERT', 'UPDATE') then to_jsonb(NEW) end,
    nullif(btrim(request_headers ->> 'x-request-id'), '')
  );

  return coalesce(NEW, OLD);
end;
$$;

revoke all on function public.capture_admin_audit()
  from public, anon, authenticated;

drop trigger if exists projects_admin_audit on public.projects;
create trigger projects_admin_audit
  after insert or update or delete on public.projects
  for each row execute function public.capture_admin_audit();

drop trigger if exists expenses_admin_audit on public.expenses;
create trigger expenses_admin_audit
  after insert or update or delete on public.expenses
  for each row execute function public.capture_admin_audit();

drop trigger if exists finance_documents_admin_audit on public.finance_documents;
create trigger finance_documents_admin_audit
  after insert or update or delete on public.finance_documents
  for each row execute function public.capture_admin_audit();

drop trigger if exists official_records_admin_audit on public.official_records;
create trigger official_records_admin_audit
  after insert or update or delete on public.official_records
  for each row execute function public.capture_admin_audit();

drop trigger if exists reports_admin_audit on public.reports;
create trigger reports_admin_audit
  after insert or update or delete on public.reports
  for each row execute function public.capture_admin_audit();

drop trigger if exists officers_admin_audit on public.officers;
create trigger officers_admin_audit
  after insert or update or delete on public.officers
  for each row execute function public.capture_admin_audit();

drop trigger if exists meetings_admin_audit on public.meetings;
create trigger meetings_admin_audit
  after insert or update or delete on public.meetings
  for each row execute function public.capture_admin_audit();

drop trigger if exists meeting_attendance_admin_audit on public.meeting_attendance;
create trigger meeting_attendance_admin_audit
  after insert or update or delete on public.meeting_attendance
  for each row execute function public.capture_admin_audit();

drop trigger if exists messages_admin_audit on public.messages;
create trigger messages_admin_audit
  after insert or update or delete on public.messages
  for each row execute function public.capture_admin_audit();

drop trigger if exists site_settings_admin_audit on public.site_settings;
create trigger site_settings_admin_audit
  after insert or update or delete on public.site_settings
  for each row execute function public.capture_admin_audit();
