-- SECFIX fix round 2: correct the atomic RPCs from 20260929000010 without
-- adding moving parts. Every function is CREATE OR REPLACE so replay is
-- safe. Rehearse on disposable PostgreSQL before release.
-- Lock semantics: https://www.postgresql.org/docs/current/explicit-locking.html

-- M3: the project patch carries a MANDATORY stale version. The 4th argument
-- has no default and NULL is rejected, so no caller can bypass the CAS.
-- The predecessor JSON-object checks are restored.
drop function if exists public.admin_update_project(text, text, jsonb);
drop function if exists public.admin_update_project(text, text, jsonb, timestamptz);
create or replace function public.admin_update_project(
  p_project_id text,
  p_term_id text,
  p_patch jsonb,
  p_expected_updated_at timestamptz
)
returns setof public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
  current public.projects%rowtype;
  merged_details jsonb;
begin
  if p_project_id is null or p_term_id is null or p_patch is null then
    return;
  end if;
  if jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Project patch must be a JSON object.' using errcode = '22023';
  end if;
  if (p_patch ? 'details') and jsonb_typeof(p_patch -> 'details') <> 'object' then
    raise exception 'Project details patch must be a JSON object.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null then
    return;
  end if;

  select * into current
    from public.projects
    where id = p_project_id and term_id = p_term_id
    for update;
  if not found then
    return;
  end if;
  if current.updated_at is distinct from p_expected_updated_at then
    return;
  end if;

  merged_details := coalesce(current.details, '{}'::jsonb)
    || coalesce(p_patch -> 'details', '{}'::jsonb);

  update public.projects
    set name = coalesce((p_patch ->> 'name'), current.name),
        slug = coalesce((p_patch ->> 'slug'), current.slug),
        status = coalesce((p_patch ->> 'status'), current.status),
        published = coalesce((p_patch ->> 'published')::boolean, current.published),
        summary = coalesce((p_patch ->> 'summary'), current.summary),
        details = merged_details
    where id = current.id and term_id = current.term_id
    returning * into current;
  return next current;
end;
$$;

revoke all on function public.admin_update_project(text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_project(text, text, jsonb, timestamptz)
  to service_role;

-- M6/H2: officer-account write with the identifier collision fixed
-- (v_sections, never bare `sections`).
create or replace function public.admin_save_officer_account(
  p_account jsonb,
  p_expected_version integer,
  p_actor text,
  p_action text,
  p_request_id text,
  p_reason text,
  p_before jsonb,
  p_after jsonb
)
returns setof public.admin_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  current public.admin_accounts%rowtype;
  saved public.admin_accounts%rowtype;
  account_id uuid;
  v_sections text[];
begin
  if p_account is null
     or p_actor is null or length(btrim(p_actor)) = 0
     or p_action not in ('account.invite', 'account.access', 'account.resend', 'account.revoke') then
    return;
  end if;
  begin
    account_id := (p_account ->> 'id')::uuid;
  exception when others then
    return;
  end;
  if p_account ->> 'email' is null
     or position('@' in p_account ->> 'email') = 0 then
    return;
  end if;
  begin
    v_sections := array(select jsonb_array_elements_text(p_account -> 'sections'));
  exception when others then
    return;
  end;
  if v_sections is null or array_length(v_sections, 1) is null then
    return;
  end if;

  select * into current
    from public.admin_accounts
    where id = account_id and council_id = 'fte-ssc'
    for update;

  if not found then
    if p_expected_version is not null then
      return;
    end if;
    insert into public.admin_accounts (
      id, council_id, officer_id, email, password_hash, sections, active,
      session_epoch, setup_token_hash, setup_expires_at, last_sign_in_at,
      version, created_at, updated_at
    ) values (
      account_id, 'fte-ssc',
      nullif(btrim(p_account ->> 'officer_id'), ''),
      btrim(p_account ->> 'email'),
      nullif(p_account ->> 'password_hash', ''),
      v_sections,
      coalesce((p_account ->> 'active')::boolean, true),
      coalesce(nullif(p_account ->> 'session_epoch', '')::integer, 1),
      nullif(p_account ->> 'setup_token_hash', ''),
      nullif(p_account ->> 'setup_expires_at', '')::timestamptz,
      nullif(p_account ->> 'last_sign_in_at', '')::timestamptz,
      1, clock_timestamp(), clock_timestamp()
    )
    returning * into saved;
  else
    if p_expected_version is null or current.version != p_expected_version then
      return;
    end if;
    update public.admin_accounts
      set officer_id = nullif(btrim(p_account ->> 'officer_id'), ''),
          email = btrim(p_account ->> 'email'),
          password_hash = nullif(p_account ->> 'password_hash', ''),
          sections = v_sections,
          active = coalesce((p_account ->> 'active')::boolean, current.active),
          session_epoch = coalesce(nullif(p_account ->> 'session_epoch', '')::integer, current.session_epoch),
          setup_token_hash = nullif(p_account ->> 'setup_token_hash', ''),
          setup_expires_at = nullif(p_account ->> 'setup_expires_at', '')::timestamptz,
          last_sign_in_at = nullif(p_account ->> 'last_sign_in_at', '')::timestamptz,
          version = current.version + 1,
          updated_at = clock_timestamp()
      where id = current.id
      returning * into saved;
  end if;

  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id, reason
  ) values (
    btrim(p_actor), p_action, 'account', saved.id::text,
    p_before, p_after, nullif(btrim(coalesce(p_request_id, '')), ''),
    nullif(btrim(coalesce(left(p_reason, 500), '')), '')
  );
  return next saved;
exception when others then
  raise;
end;
$$;

revoke all on function public.admin_save_officer_account(jsonb, integer, text, text, text, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_save_officer_account(jsonb, integer, text, text, text, text, jsonb, jsonb)
  to service_role;

-- M6: key removal branches BEFORE the settings upsert so it preserves the
-- saved configuration (never writes email_from=NULL) while atomically
-- deleting the secret and appending the audit.
create or replace function public.admin_save_email_settings(
  p_settings jsonb,
  p_secret jsonb,
  p_remove_secret boolean,
  p_actor text,
  p_action text,
  p_request_id text,
  p_reason text
)
returns setof public.admin_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous public.admin_settings%rowtype;
  saved public.admin_settings%rowtype;
  notify_to text[];
begin
  if p_actor is null or length(btrim(p_actor)) = 0
     or p_action not in ('email.save', 'email.key_remove') then
    return;
  end if;

  select * into previous
    from public.admin_settings
    where council_id = 'fte-ssc'
    for update;

  if coalesce(p_remove_secret, false) then
    if previous.council_id is null then
      return;
    end if;
    saved := previous;
    delete from public.admin_secrets where name = 'resend';
    update public.admin_settings
      set email_test_state = 'not_configured',
          email_test_at = clock_timestamp(),
          email_test_detail = 'Saved key removed.',
          updated_at = clock_timestamp()
      where council_id = 'fte-ssc'
      returning * into saved;
  else
    if p_settings is null then
      return;
    end if;
    begin
      notify_to := array(select jsonb_array_elements_text(p_settings -> 'email_notify_to'));
    exception when others then
      notify_to := array[]::text[];
    end;

    insert into public.admin_settings (
      council_id, email_from, email_notify_to, notify_on_feedback,
      allow_email_replies, ask_email_on_feedback, updated_at
    ) values (
      'fte-ssc',
      p_settings ->> 'email_from',
      notify_to,
      coalesce((p_settings ->> 'notify_on_feedback')::boolean, false),
      coalesce((p_settings ->> 'allow_email_replies')::boolean, false),
      coalesce((p_settings ->> 'ask_email_on_feedback')::boolean, false),
      clock_timestamp()
    )
    on conflict (council_id) do update set
      email_from = excluded.email_from,
      email_notify_to = excluded.email_notify_to,
      notify_on_feedback = excluded.notify_on_feedback,
      allow_email_replies = excluded.allow_email_replies,
      ask_email_on_feedback = excluded.ask_email_on_feedback,
      updated_at = clock_timestamp()
    returning * into saved;

    if p_secret is not null then
      insert into public.admin_secrets (name, ciphertext, iv, tag, updated_at)
      values (
        'resend',
        p_secret ->> 'ciphertext', p_secret ->> 'iv', p_secret ->> 'tag',
        clock_timestamp()
      )
      on conflict (name) do update set
        ciphertext = excluded.ciphertext,
        iv = excluded.iv,
        tag = excluded.tag,
        updated_at = clock_timestamp();
    end if;
  end if;

  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id, reason
  ) values (
    btrim(p_actor), p_action, 'email_settings', 'fte-ssc',
    case when previous.council_id is null then null else to_jsonb(previous) - 'email_test_detail' end,
    to_jsonb(saved) - 'email_test_detail',
    nullif(btrim(coalesce(p_request_id, '')), ''),
    nullif(btrim(coalesce(left(p_reason, 500), '')), '')
  );
  return next saved;
exception when others then
  raise;
end;
$$;

revoke all on function public.admin_save_email_settings(jsonb, jsonb, boolean, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_save_email_settings(jsonb, jsonb, boolean, text, text, text, text)
  to service_role;

-- Meeting attendance now accepts the canonical allowlist. Legacy `Absent`
-- rows are preserved by the widened check below; new writes normalize
-- `Absent` to `Unexcused` in the RPCs.
do $$
begin
  alter table public.meeting_attendance drop constraint if exists meeting_attendance_status_check;
  alter table public.meeting_attendance
    add constraint meeting_attendance_status_check
    check (status in ('Present', 'Late', 'Excused', 'Unexcused', 'Absent'));
exception when others then
  null;
end;
$$;

-- M8: attendance corrections UPSERT only the supplied rows and never delete
-- omitted rows (same as the sandbox). The version is mandatory: NULL is
-- rejected. Lock order is always the parent meeting, then officer rows
-- sorted by id. Every writer bumps the parent generation so a stale
-- correction conflicts instead of overwriting newer attendance.
create or replace function public.admin_correct_meeting(
  p_meeting_id text,
  p_term_id text,
  p_patch jsonb,
  p_attendance jsonb,
  p_expected_updated_at timestamptz,
  p_actor text,
  p_request_id text,
  p_reason text
)
returns setof public.meetings
language plpgsql
security definer
set search_path = ''
as $$
declare
  current public.meetings%rowtype;
  saved public.meetings%rowtype;
  v_attendance jsonb;
  v_officer_id text;
  v_status text;
  v_officer_ids text[];
begin
  if p_meeting_id is null or p_term_id is null
     or p_actor is null or length(btrim(p_actor)) = 0 then
    return;
  end if;
  if p_expected_updated_at is null then
    return;
  end if;

  select * into current
    from public.meetings
    where id = p_meeting_id and term_id = p_term_id
    for update;
  if not found then
    return;
  end if;
  if current.updated_at is distinct from p_expected_updated_at then
    return;
  end if;

  if p_attendance is not null then
    if jsonb_typeof(p_attendance) != 'array' then
      raise exception 'Meeting attendance is invalid.' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct elem ->> 'officer_id' order by elem ->> 'officer_id'), array[]::text[])
      into v_officer_ids
      from jsonb_array_elements(p_attendance) as elem;
    if array_length(v_officer_ids, 1) is not null then
      perform 1
        from public.officers
        where term_id = p_term_id and id = any (v_officer_ids)
        order by id
        for update;
    end if;
    for v_attendance in select * from jsonb_array_elements(p_attendance) loop
      v_officer_id := v_attendance ->> 'officer_id';
      v_status := v_attendance ->> 'status';
      if v_status = 'Absent' then
        v_status := 'Unexcused';
      end if;
      if v_officer_id is null
         or v_status is null
         or not (v_status in ('Present', 'Late', 'Excused', 'Unexcused')) then
        raise exception 'Meeting attendance is invalid.' using errcode = '22023';
      end if;
      if not exists(
        select 1 from public.officers
        where id = v_officer_id and term_id = p_term_id and active
      ) then
        raise exception 'Officer was not found.';
      end if;
    end loop;
  end if;

  update public.meetings
    set title = coalesce(p_patch ->> 'title', current.title),
        label = coalesce(p_patch ->> 'title', p_patch ->> 'label', current.label),
        meeting_date = coalesce((p_patch ->> 'meeting_date')::date, current.meeting_date),
        time_label = coalesce(p_patch ->> 'time_label', current.time_label),
        location = coalesce(p_patch ->> 'location', current.location),
        meeting_type = coalesce(p_patch ->> 'meeting_type', current.meeting_type),
        agenda = coalesce(p_patch -> 'agenda', current.agenda),
        updated_at = clock_timestamp()
    where id = current.id and term_id = current.term_id
    returning * into saved;

  if p_attendance is not null then
    insert into public.meeting_attendance (meeting_id, term_id, officer_id, status)
      select saved.id, saved.term_id,
             case when attendance_row.value ->> 'officer_id' is null then null
                  else attendance_row.value ->> 'officer_id' end,
             case when attendance_row.value ->> 'status' = 'Absent' then 'Unexcused'
                  else attendance_row.value ->> 'status' end
        from jsonb_array_elements(p_attendance) as attendance_row(value)
      on conflict (meeting_id, officer_id) do update set
        status = excluded.status,
        recorded_at = clock_timestamp();
  end if;

  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id, reason
  ) values (
    btrim(p_actor), 'meeting.correct', 'meeting', saved.id,
    to_jsonb(current), to_jsonb(saved),
    nullif(btrim(coalesce(p_request_id, '')), ''),
    nullif(btrim(coalesce(left(p_reason, 500), '')), '')
  );
  return next saved;
exception when others then
  raise;
end;
$$;

revoke all on function public.admin_correct_meeting(text, text, jsonb, jsonb, timestamptz, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_correct_meeting(text, text, jsonb, jsonb, timestamptz, text, text, text)
  to service_role;

-- M8: the ordinary attendance writer serializes on the parent meeting and
-- advances its generation, with the same meeting-then-officers lock order.
create or replace function public.admin_set_meeting_attendance(
  p_meeting_id text,
  p_officer_id text,
  p_term_id text,
  p_status text
)
returns setof public.meeting_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := p_status;
begin
  if v_status = 'Absent' then
    v_status := 'Unexcused';
  end if;
  if p_meeting_id is null or p_officer_id is null or p_term_id is null
     or v_status is null
     or not (v_status in ('Present', 'Late', 'Excused', 'Unexcused')) then
    raise exception 'Meeting attendance is invalid.' using errcode = '22023';
  end if;

  perform 1
    from public.meetings
    where id = p_meeting_id and term_id = p_term_id
    for update;
  if not found then
    raise exception 'Meeting was not found.';
  end if;

  perform 1
    from public.officers
    where id = p_officer_id and term_id = p_term_id and active
    for update;
  if not found then
    raise exception 'Officer was not found.';
  end if;

  update public.meetings
    set updated_at = clock_timestamp()
    where id = p_meeting_id and term_id = p_term_id;

  return query
    insert into public.meeting_attendance as attendance (meeting_id, term_id, officer_id, status)
    values (p_meeting_id, p_term_id, p_officer_id, v_status)
    on conflict (meeting_id, officer_id) do update set
      status = excluded.status,
      recorded_at = clock_timestamp()
    returning attendance.*;
end;
$$;

revoke all on function public.admin_set_meeting_attendance(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_meeting_attendance(text, text, text, text)
  to service_role;

-- H4: atomic project deletion. The public-state, version and link checks
-- run inside the same locked transaction as the delete, so a race cannot
-- slip a public or linked project through the separate TypeScript pre-check.
create or replace function public.admin_delete_project(
  p_project_id text,
  p_term_id text,
  p_expected_updated_at timestamptz,
  p_actor text,
  p_request_id text,
  p_reason text
)
returns setof public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
  current public.projects%rowtype;
  v_receipt text;
begin
  if p_project_id is null or p_term_id is null then
    return;
  end if;
  if p_expected_updated_at is null then
    return;
  end if;
  if p_actor is null or length(btrim(p_actor)) = 0 then
    return;
  end if;

  select * into current
    from public.projects
    where id = p_project_id and term_id = p_term_id
    for update;
  if not found then
    return;
  end if;
  if current.updated_at is distinct from p_expected_updated_at then
    return;
  end if;
  if current.published then
    return;
  end if;
  if current.details ? 'linkedReceipt'
     and current.details ->> 'linkedReceipt' is not null
     and length(current.details ->> 'linkedReceipt') > 0 then
    v_receipt := current.details ->> 'linkedReceipt';
    if exists(
      select 1 from public.expenses
      where term_id = p_term_id and receipt = v_receipt
    ) then
      return;
    end if;
  end if;

  delete from public.projects
    where id = current.id and term_id = current.term_id
    returning * into current;

  insert into public.admin_audit_log (
    actor, action, entity_type, entity_id, "before", "after", request_id, reason
  ) values (
    btrim(p_actor), 'project.delete', 'project', p_project_id,
    to_jsonb(current), null,
    nullif(btrim(coalesce(p_request_id, '')), ''),
    nullif(btrim(coalesce(left(p_reason, 500), '')), '')
  );
  return next current;
exception when others then
  raise;
end;
$$;

revoke all on function public.admin_delete_project(text, text, timestamptz, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_delete_project(text, text, timestamptz, text, text, text)
  to service_role;
