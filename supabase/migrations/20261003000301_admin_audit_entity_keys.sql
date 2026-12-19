-- Lane DAL4: the audit trigger stamped every row with the row's `id`
-- column, but three audited tables have no `id`: expenses key on `receipt`,
-- site_settings on `council_id`, and meeting_attendance on the pair
-- (meeting_id, officer_id). Those audit rows landed with entity_id = null, so
-- the live history read (entity_id=eq.<key>, and entity_id=like.<meeting>:*
-- for attendance) never matched them: an expense's corrections, a site-text
-- save and every attendance correction were invisible in production while the
-- sandbox showed them. Resolve the key per table instead of assuming `id`,
-- and backfill the rows already written.
--
-- Audited tables and their real keys (checked against 20260926000001_core.sql
-- and 20260928000003_meeting_management_fields.sql):
--   projects/officers/meetings/messages/academic_terms -> id
--   finance_documents/official_records/reports        -> id
--   expenses                                          -> receipt
--   site_settings                                     -> council_id
--   meeting_attendance                                -> meeting_id:officer_id
-- Reapplying is safe: the function is replaced, and the backfill only
-- touches rows whose entity_id is still null. Rehearse on disposable
-- PostgreSQL before release.

-- The key is resolved from the row snapshots, so NEW/OLD stay inside the
-- trigger function and this helper stays a pure function of its arguments
-- (it can be unit-tested against plain jsonb).
create or replace function public.admin_audit_entity_key(
  table_name text,
  new_row jsonb,
  old_row jsonb
)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
    when table_name = 'expenses' then coalesce(
      nullif(btrim(new_row ->> 'receipt'), ''),
      nullif(btrim(old_row ->> 'receipt'), '')
    )
    when table_name = 'meeting_attendance' then
      -- Composite key, rendered the way the history read expects it:
      -- entity_id = like.<meeting_id>:* finds every attendance row.
      -- coalesce(old_row, ...) matters on DELETE, where NEW is null, and
      -- BOTH components must be present: a half-known pair would render a
      -- key the like. filter can never match, which is the invisible-row bug
      -- this migration exists to fix. A partial row stays null instead.
      case
        when nullif(btrim(coalesce(new_row ->> 'meeting_id', old_row ->> 'meeting_id')), '') is null
          or nullif(btrim(coalesce(new_row ->> 'officer_id', old_row ->> 'officer_id')), '') is null
          then null
        else btrim(coalesce(new_row ->> 'meeting_id', old_row ->> 'meeting_id'))
          || ':'
          || btrim(coalesce(new_row ->> 'officer_id', old_row ->> 'officer_id'))
      end
    when table_name = 'site_settings' then coalesce(
      nullif(btrim(new_row ->> 'council_id'), ''),
      nullif(btrim(old_row ->> 'council_id'), '')
    )
    else coalesce(
      nullif(btrim(new_row ->> 'id'), ''),
      nullif(btrim(old_row ->> 'id'), '')
    )
  end;
$$;

revoke all on function public.admin_audit_entity_key(text, jsonb, jsonb)
  from public, anon, authenticated;

-- The trigger snapshots whole rows, so the messages table would otherwise copy
-- sender_email into admin_audit_log: a second copy of a citizen's personal
-- address under a different (append-only, service-role-only) reader set. The
-- audit log exists to render the transition (status, topic, text), never the
-- address, so the column is dropped here. Key resolution keeps the raw row.
create or replace function public.admin_audit_snapshot(table_name text, row_data jsonb)
returns jsonb
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
    when table_name = 'messages' then row_data - 'sender_email'
    else row_data
  end;
$$;

revoke all on function public.admin_audit_snapshot(text, jsonb)
  from public, anon, authenticated;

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
  -- The key is resolved from the full row, then the PII column is dropped
  -- from the snapshot that is stored. A feedback row's sender_email is a
  -- citizen's personal address; the audit log needs the transition (status,
  -- topic, text) to render history, not the address, so sender_email is
  -- removed before the snapshot is written. The history view never reads it.
  values (
    coalesce(nullif(btrim(request_headers ->> 'x-admin-actor'), ''), session_user::text),
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    public.admin_audit_entity_key(TG_TABLE_NAME, to_jsonb(NEW), to_jsonb(OLD)),
    case when TG_OP in ('UPDATE', 'DELETE') then public.admin_audit_snapshot(TG_TABLE_NAME, to_jsonb(OLD)) end,
    case when TG_OP in ('INSERT', 'UPDATE') then public.admin_audit_snapshot(TG_TABLE_NAME, to_jsonb(NEW)) end,
    nullif(btrim(request_headers ->> 'x-request-id'), ''),
    reason_value
  );

  return coalesce(NEW, OLD);
end;
$$;

revoke all on function public.capture_admin_audit() from public, anon, authenticated;

-- Backfill the audit rows written before this migration. The key is in the
-- captured row snapshots, so no join against the (possibly changed) tables
-- is needed, and each update is restricted to its own entity_type plus a
-- still-null entity_id.
--
-- admin_audit_log carries an append-only trigger (reject_admin_audit_log_mutation),
-- so the backfill must lift that guard for exactly these statements and
-- restore it immediately afterwards. Without the toggle the migration only
-- passes on a database that happens to hold no pre-migration rows, and fails
-- on the production case it exists to repair. The whole backfill runs in one
-- explicit transaction so the guard cannot stay suspended if a statement fails.
do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgrelid = 'public.admin_audit_log'::regclass
      and tgname = 'admin_audit_log_reject_mutation'
      and not tgisinternal
  ) then
    raise exception 'DAL4: admin_audit_log_reject_mutation trigger missing; refusing to backfill';
  end if;

  execute 'alter table public.admin_audit_log disable trigger admin_audit_log_reject_mutation';

  update public.admin_audit_log
  set entity_id = coalesce(
      nullif(btrim("before" ->> 'receipt'), ''),
      nullif(btrim("after" ->> 'receipt'), '')
    )
  where entity_id is null and entity_type = 'expenses';

  -- Both parts must be present. concat_ws would silently drop a NULL part and
  -- emit a bare meeting id that reads as a different entity, so a snapshot
  -- with only one half stays unresolved (entity_id null) instead of mislabelled.
  update public.admin_audit_log
  set entity_id = case
      when coalesce(
             nullif(btrim("before" ->> 'meeting_id'), ''),
             nullif(btrim("after" ->> 'meeting_id'), '')
           ) is not null
        and coalesce(
             nullif(btrim("before" ->> 'officer_id'), ''),
             nullif(btrim("after" ->> 'officer_id'), '')
           ) is not null
      then concat(
          coalesce(
            nullif(btrim("before" ->> 'meeting_id'), ''),
            nullif(btrim("after" ->> 'meeting_id'), '')
          ),
          ':',
          coalesce(
            nullif(btrim("before" ->> 'officer_id'), ''),
            nullif(btrim("after" ->> 'officer_id'), '')
          )
        )
      else null
    end
  where entity_id is null and entity_type = 'meeting_attendance';

  update public.admin_audit_log
  set entity_id = coalesce(
      nullif(btrim("before" ->> 'council_id'), ''),
      nullif(btrim("after" ->> 'council_id'), '')
    )
  where entity_id is null and entity_type = 'site_settings';

  execute 'alter table public.admin_audit_log enable trigger admin_audit_log_reject_mutation';
end;
$$;