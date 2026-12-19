-- M6/M8/M3: each account, email-settings and meeting-correction mutation
-- commits together with its audit row in ONE database transaction. A failing
-- audit aborts the mutation, so a change can never persist without history.
-- Reapplying is safe. Rehearse on disposable PostgreSQL before release.
-- Lock semantics: https://www.postgresql.org/docs/current/explicit-locking.html

-- M3/M8 infrastructure: the projects and meetings tables predate the
-- correction version stamp, so conditional writes had nothing to predicate
-- on. Backfill the column (existing rows read as now()) and keep it moving
-- with a trigger, so EVERY writer bumps the generation, not just the RPCs.
alter table public.projects
  add column if not exists updated_at timestamptz not null default now();
alter table public.meetings
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  NEW.updated_at := clock_timestamp();
  return NEW;
end;
$$;

drop trigger if exists projects_touch_updated_at on public.projects;
create trigger projects_touch_updated_at
  before update on public.projects
  for each row execute function public.touch_updated_at();

drop trigger if exists meetings_touch_updated_at on public.meetings;
create trigger meetings_touch_updated_at
  before update on public.meetings
  for each row execute function public.touch_updated_at();

revoke all on function public.touch_updated_at()
  from public, anon, authenticated, service_role;
grant execute on function public.touch_updated_at()
  to service_role;

-- M3: project updates now carry the stale version into the RPC. A NULL
-- expected version (direct edits, never corrections) skips the check; a
-- stale version returns zero rows so the caller reports a conflict. The old
-- three-argument shape is dropped so no caller can silently bypass the check.
drop function if exists public.admin_update_project(text, text, jsonb);
create or replace function public.admin_update_project(
  p_project_id text,
  p_term_id text,
  p_patch jsonb,
  p_expected_updated_at timestamptz default null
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

  select * into current
    from public.projects
    where id = p_project_id and term_id = p_term_id
    for update;
  if not found then
    return;
  end if;
  if p_expected_updated_at is not null
     and current.updated_at is distinct from p_expected_updated_at then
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
        details = merged_details,
        updated_at = clock_timestamp()
    where id = current.id and term_id = current.term_id
    returning * into current;
  return next current;
end;
$$;

revoke all on function public.admin_update_project(text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_project(text, text, jsonb, timestamptz)
  to service_role;

-- M6: single-transaction officer-account write (invite, access change,
-- resend, revoke) with its sanitized audit. The caller supplies the full
-- row; only approved account fields are stored and only the caller-built
-- sanitized before/after (never hashes) reach the audit log.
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
  sections text[];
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
    sections := array(select jsonb_array_elements_text(p_account -> 'sections'));
  exception when others then
    return;
  end;
  if sections is null or array_length(sections, 1) is null then
    return;
  end if;

  select * into current
    from public.admin_accounts
    where id = account_id and council_id = 'fte-ssc'
    for update;

  if not found then
    -- Inserts carry no expected version; an update racing an insert fails.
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
      sections,
      coalesce((p_account ->> 'active')::boolean, true),
      coalesce(nullif(p_account ->> 'session_epoch', '')::integer, 1),
      nullif(p_account ->> 'setup_token_hash', ''),
      nullif(p_account ->> 'setup_expires_at', '')::timestamptz,
      nullif(p_account ->> 'last_sign_in_at', '')::timestamptz,
      1, clock_timestamp(), clock_timestamp()
    )
    returning * into saved;
  else
    -- H2: the version predicate is the compare-and-swap. A concurrent
    -- writer (same millisecond or another instance) makes this return zero
    -- rows instead of silently overwriting the winner.
    if p_expected_version is null or current.version != p_expected_version then
      return;
    end if;
    update public.admin_accounts
      set officer_id = nullif(btrim(p_account ->> 'officer_id'), ''),
          email = btrim(p_account ->> 'email'),
          password_hash = nullif(p_account ->> 'password_hash', ''),
          sections = sections,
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
  -- Any failure (including the audit insert) aborts the whole transaction.
  raise;
end;
$$;

revoke all on function public.admin_save_officer_account(jsonb, integer, text, text, text, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_save_officer_account(jsonb, integer, text, text, text, text, jsonb, jsonb)
  to service_role;

-- M6: single-transaction email-settings save / provider-key removal with
-- its audit. Secrets never reach the audit log: only key-change metadata
-- (configured flag) is recorded.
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
  if p_settings is null
     or p_actor is null or length(btrim(p_actor)) = 0
     or p_action not in ('email.save', 'email.key_remove') then
    return;
  end if;
  begin
    notify_to := array(select jsonb_array_elements_text(p_settings -> 'email_notify_to'));
  exception when others then
    notify_to := array[]::text[];
  end;

  select * into previous
    from public.admin_settings
    where council_id = 'fte-ssc'
    for update;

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

  if coalesce(p_remove_secret, false) then
    delete from public.admin_secrets where name = 'resend';
  elsif p_secret is not null then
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

-- M8: a meeting correction (details + attendance + version check + audit)
-- commits as one transaction. Callers validate everything first and never
-- send a partial write.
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
  entry jsonb;
  officer_exists boolean;
  officer_active boolean;
begin
  if p_meeting_id is null or p_term_id is null
     or p_actor is null or length(btrim(p_actor)) = 0 then
    return;
  end if;

  select * into current
    from public.meetings
    where id = p_meeting_id and term_id = p_term_id
    for update;
  if not found then
    return;
  end if;
  if p_expected_updated_at is not null
     and current.updated_at is distinct from p_expected_updated_at then
    return;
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
    if jsonb_typeof(p_attendance) != 'array' then
      raise exception 'Meeting attendance is invalid.';
    end if;
    for entry in select * from jsonb_array_elements(p_attendance) loop
      if entry ->> 'officer_id' is null
         or entry ->> 'status' is null
         or not (entry ->> 'status' in ('Present', 'Absent', 'Late', 'Excused')) then
        raise exception 'Meeting attendance is invalid.';
      end if;
      select exists(
        select 1 from public.officers
        where id = entry ->> 'officer_id' and term_id = p_term_id
      ) into officer_exists;
      if not officer_exists then
        raise exception 'Officer was not found.';
      end if;
      select coalesce(
        (select active from public.officers
         where id = entry ->> 'officer_id' and term_id = p_term_id),
        true
      ) into officer_active;
      if not officer_active then
        raise exception 'Inactive officers cannot be added to meeting attendance.';
      end if;
    end loop;
    delete from public.meeting_attendance
      where meeting_id = saved.id and term_id = saved.term_id;
    insert into public.meeting_attendance (meeting_id, term_id, officer_id, status)
      select saved.id, saved.term_id, entry ->> 'officer_id', entry ->> 'status'
      from jsonb_array_elements(p_attendance) as entry;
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
