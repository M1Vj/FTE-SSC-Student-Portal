-- DAL3a carries the operator reason into the audit log (lane DAL3a).
-- The store sends x-admin-reason-b64 (base64 utf8, trimmed, empty as null).
-- Existing actor and request-id logic is preserved. Reapplying is safe.

alter table public.admin_audit_log
  add column if not exists reason text check (char_length(reason) <= 500);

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
  begin
    request_headers := current_setting('request.headers', true)::json;
  exception when others then
    request_headers := '{}'::json;
  end;
  request_headers := coalesce(request_headers, '{}'::json);
  reason_header := nullif(btrim(request_headers ->> 'x-admin-reason-b64'), '');
  if reason_header is null then
    reason_value := null;
  else
    begin
      reason_value := nullif(btrim(convert_from(decode(reason_header, 'base64'), 'UTF8')), '');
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
  values (
    coalesce(nullif(btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text),
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    coalesce((to_jsonb(NEW) ->> 'id'), (to_jsonb(OLD) ->> 'id')),
    case when TG_OP in ('UPDATE', 'DELETE') then to_jsonb(OLD) end,
    case when TG_OP in ('INSERT', 'UPDATE') then to_jsonb(NEW) end,
    nullif(btrim(request_headers ->> 'x-request-id'), ''),
    reason_value
  );

  return coalesce(NEW, OLD);
end;
$$;

revoke all on function public.capture_admin_audit()
  from public, anon, authenticated;

drop trigger if exists academic_terms_admin_audit on public.academic_terms;
create trigger academic_terms_admin_audit
  after insert or update or delete on public.academic_terms
  for each row execute function public.capture_admin_audit();