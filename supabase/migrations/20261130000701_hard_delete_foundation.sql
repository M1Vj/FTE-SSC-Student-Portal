begin;

create table if not exists public.admin_tombstones (
  id uuid primary key default gen_random_uuid(),
  entity_kind text not null,
  entity_id text not null,
  label text not null,
  actor text not null,
  reason text not null,
  deleted_at timestamptz not null default now()
);

alter table public.admin_tombstones enable row level security;
revoke all on public.admin_tombstones from public, anon, authenticated, service_role;
grant select on public.admin_tombstones to service_role;

create index if not exists admin_tombstones_deleted_at_idx
  on public.admin_tombstones (deleted_at desc, id desc);

create or replace function public.reject_admin_audit_log_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  -- A request can set a custom GUC, so also check the effective definer identity.
  if current_setting('fte.hard_delete_audit', true) = 'on' and current_user = (
    select pg_get_userbyid(proowner) from pg_proc
    where oid = to_regprocedure('public.admin_hard_delete(text,text,text,timestamptz,text,text)')
  ) then
    return case when TG_OP = 'DELETE' then OLD else NEW end;
  end if;
  raise exception 'admin_audit_log is append-only';
end;
$$;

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
    ) as document;

revoke all on public.admin_hard_delete_media_refs from public, anon, authenticated, service_role;

create or replace function public.admin_hard_delete_project_details(
  details jsonb, kind text, entity_id text
) returns jsonb language sql immutable set search_path = '' as $$
  select
    case when kind = 'expense' and details ->> 'linkedReceipt' = entity_id
      then details - 'linkedReceipt' else details end
    || case when kind = 'expense' and jsonb_typeof(details -> 'linkedReceipts') = 'array'
      and details -> 'linkedReceipts' ? entity_id
      then jsonb_build_object('linkedReceipts', (details -> 'linkedReceipts') - entity_id)
      else '{}'::jsonb end
    || case when jsonb_typeof(details -> 'documents') = 'array' then jsonb_build_object(
      'documents', (select coalesce(jsonb_agg(item order by position), '[]'::jsonb)
        from jsonb_array_elements(details -> 'documents') with ordinality as doc(item, position)
        where item ->> 'id' is distinct from entity_id)
    ) else '{}'::jsonb end;
$$;
revoke all on function public.admin_hard_delete_project_details(jsonb, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.admin_hard_delete(
  p_kind text,
  p_id text,
  p_term_id text,
  p_expected_updated_at timestamptz,
  p_actor text,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target_table text;
  key_column text := 'id';
  label_column text;
  audit_kinds text[];
  target_row jsonb;
  target_term text;
  label text;
  candidate_paths text[];
  storage_paths jsonb;
  decision_date date;
  current_term_id text;
  cascade_table text;
  officer_ids text[];
  scope_prefix text;
  audit_prior text;
  historical_paths text[];
begin
  if nullif(btrim(p_actor), '') is null or p_id is null
    or coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'Provide an item and a reason of 10 to 500 characters.' using errcode = 'PT422';
  end if;

  case p_kind
    when 'project' then target_table := 'projects'; label_column := 'name'; audit_kinds := array['project', 'projects'];
    when 'event' then target_table := 'events'; label_column := 'title'; audit_kinds := array['event', 'events'];
    when 'expense' then target_table := 'expenses'; key_column := 'receipt'; label_column := 'receipt'; audit_kinds := array['expense', 'expenses'];
    when 'record' then target_table := 'official_records'; label_column := 'title'; audit_kinds := array['record', 'official_record', 'official_records'];
    when 'meeting' then target_table := 'meetings'; label_column := 'title'; audit_kinds := array['meeting', 'meetings'];
    when 'officer' then target_table := 'officers'; label_column := 'name'; audit_kinds := array['officer', 'officers'];
    when 'message' then target_table := 'messages'; label_column := 'topic'; audit_kinds := array['message', 'messages'];
    when 'term' then target_table := 'academic_terms'; label_column := 'label'; audit_kinds := array['term', 'academic_term', 'academic_terms'];
    else raise exception 'Choose a deletable item.' using errcode = 'PT422';
  end case;

  if p_kind = 'term' then
    perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
    decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
    select id into current_term_id from public.academic_terms
      where council_id = 'fte-ssc' and publication_status = 'published'
        and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
      order by is_current desc, starts_on desc, id desc limit 1;
    if p_id = current_term_id then
      raise exception 'Set another published term as current before deleting this term.' using errcode = 'PT409';
    end if;
  elsif p_kind not in ('event', 'message') then
    if p_term_id is null or p_term_id = '' then
      raise exception 'An academic term is required.' using errcode = 'PT422';
    end if;
    scope_prefix := ' and target.term_id = $2';
  end if;

  if p_kind = 'project' then
    perform pg_advisory_xact_lock(hashtextextended('project_receipts:' || p_term_id, 0));
  end if;

  execute format(
    'select to_jsonb(target) from public.%I target where target.council_id = ''fte-ssc'' and target.%I = $1%s for update',
    target_table, key_column, coalesce(scope_prefix, '')
  ) into target_row using p_id, p_term_id;
  if target_row is null then
    raise exception 'This item was not found.' using errcode = 'PT404';
  end if;
  if target_row ? 'updated_at' and (
    p_expected_updated_at is null or
    (target_row ->> 'updated_at')::timestamptz is distinct from p_expected_updated_at
  ) then
    raise exception 'Someone changed this item. Reload and review.' using errcode = 'PT409';
  end if;
  label := coalesce(nullif(target_row ->> label_column, ''), case when p_kind = 'term'
    then 'AY ' || replace(target_row ->> 'academic_year', '-', '–') || ' · ' || (target_row ->> 'name')
    else 'DELETE'
  end);
  target_term := target_row ->> 'term_id';

  if p_kind = 'term' then
    -- The locked term bars new FK references. Lock its existing content before
    -- taking the media inventory so concurrent edits cannot change that set.
    foreach cascade_table in array array['events', 'expenses', 'projects', 'officers',
      'meetings', 'official_records', 'finance_documents', 'reports'] loop
      execute format('select 1 from public.%I where term_id = $1 for update', cascade_table) using p_id;
    end loop;
    select array_agg(id) into officer_ids from public.officers where term_id = p_id;
  elsif p_kind = 'officer' then
    officer_ids := array[p_id];
  end if;

  select array_agg(distinct ref.path) into candidate_paths
    from public.admin_hard_delete_media_refs ref
    where ref.path is not null and ref.path <> ''
      and ((p_kind = 'term' and ref.term_id = p_id)
        or (ref.source = target_table and ref.id = p_id and ref.term_id = target_term));

  if p_kind = 'expense' then
    -- The existing expense UPDATE trigger takes the same lock after its row lock.
    perform pg_advisory_xact_lock(hashtextextended('project_receipts:' || target_term, 0));
    update public.projects project
      set details = public.admin_hard_delete_project_details(project.details - 'linkedReceipt', p_kind, p_id) || jsonb_build_object(
        'linkedReceipts', to_jsonb(array_remove(public.project_receipt_ids(project.details), p_id)),
        'budgetSpentCents', (
          select coalesce(sum(expense.amount_cents), 0)
            from public.expenses expense where expense.term_id = target_term
              and expense.receipt <> p_id
              and expense.receipt = any(public.project_receipt_ids(project.details))
        )
      )
      where project.term_id = target_term and p_id = any(public.project_receipt_ids(project.details));
  end if;

  if p_kind in ('expense', 'record') then
    update public.projects project
      set details = public.admin_hard_delete_project_details(project.details, p_kind, p_id)
      where project.term_id = target_term
        and project.details is distinct from public.admin_hard_delete_project_details(project.details, p_kind, p_id);
  end if;

  begin
    execute format(
      'delete from public.%I target where target.council_id = ''fte-ssc'' and target.%I = $1%s',
      target_table, key_column, coalesce(scope_prefix, '')
    ) using p_id, p_term_id;
  exception when foreign_key_violation then
    if p_kind = 'term' then
      raise exception 'This term is still referenced by protected administration records.' using errcode = 'PT409';
    end if;
    raise;
  end;

  update public.admin_accounts account
    set officer_id = null, version = version + 1, updated_at = clock_timestamp()
    where account.council_id = 'fte-ssc' and account.officer_id = any(officer_ids)
      and not exists (select 1 from public.officers officer
        where officer.council_id = account.council_id and officer.id = account.officer_id);

  audit_prior := current_setting('fte.hard_delete_audit', true);
  perform set_config('fte.hard_delete_audit', 'on', true);
  with purged as (delete from public.admin_audit_log audit
    where (audit.entity_type = any(audit_kinds) and audit.entity_id = p_id and (
        p_kind not in ('officer', 'expense', 'record')
        or coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term
        or (coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') is null
          and case p_kind
            when 'officer' then not exists (select 1 from public.officers where id = p_id)
            when 'expense' then not exists (select 1 from public.expenses where receipt = p_id)
            when 'record' then not exists (select 1 from public.official_records where id = p_id)
          end)
      ))
      or (audit.entity_type in ('meeting_attendance', 'attendance') and (
        (p_kind = 'meeting' and split_part(audit.entity_id, ':', 1) = p_id)
        or (p_kind = 'officer' and split_part(audit.entity_id, ':', 2) = p_id
          and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term)
      ))
      or (p_kind = 'term' and audit.entity_type = 'term_funds' and audit.entity_id = p_id)
      or (p_kind = 'term' and audit.entity_type in (
        'event', 'events', 'expense', 'expenses', 'project', 'projects', 'officer', 'officers',
        'meeting', 'meetings', 'meeting_attendance', 'attendance', 'record', 'official_record',
        'official_records', 'finance_document', 'finance_documents', 'report', 'reports', 'term_funds'
      ) and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = p_id)
    returning audit."before", audit."after"
  ), snapshots as (
    select snapshot from purged cross join lateral
      (values (purged."before"), (purged."after")) as data(snapshot)
  )
  select array_agg(distinct path) into historical_paths
    from snapshots cross join lateral (
      select snapshot ->> 'cover' as path
      union all select snapshot ->> 'portrait_path'
      union all select snapshot ->> 'file_path'
      union all select snapshot ->> 'minutes_file_path'
      union all select image ->> 'src' from jsonb_array_elements(
        case when jsonb_typeof(snapshot -> 'event_images') = 'array'
          then snapshot -> 'event_images' else '[]'::jsonb end
      ) image
    ) as media
    where path is not null and path <> '';
  if p_kind in ('expense', 'record') then
    with cleaned as (
      select audit.id,
        case when jsonb_typeof(audit."before" -> 'details') = 'object' then jsonb_set(
          audit."before", '{details}', public.admin_hard_delete_project_details(audit."before" -> 'details', p_kind, p_id)
        ) else audit."before" end as before_value,
        case when jsonb_typeof(audit."after" -> 'details') = 'object' then jsonb_set(
          audit."after", '{details}', public.admin_hard_delete_project_details(audit."after" -> 'details', p_kind, p_id)
        ) else audit."after" end as after_value
      from public.admin_audit_log audit
      where audit.entity_type in ('project', 'projects')
        and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term
    )
    update public.admin_audit_log audit set "before" = cleaned.before_value, "after" = cleaned.after_value
      from cleaned
      where audit.id = cleaned.id
        and (audit."before" is distinct from cleaned.before_value or audit."after" is distinct from cleaned.after_value);
  end if;
  perform set_config('fte.hard_delete_audit', coalesce(audit_prior, 'off'), true);

  insert into public.admin_tombstones (entity_kind, entity_id, label, actor, reason)
    values (p_kind, p_id, label, btrim(p_actor), btrim(p_reason));

  select coalesce(jsonb_agg(candidate.object_path order by candidate.object_path), '[]'::jsonb) into storage_paths
    from (select distinct unnest(candidate_paths || historical_paths) as object_path) as candidate
    where not exists (select 1 from public.admin_hard_delete_media_refs ref where ref.path = candidate.object_path);
  return jsonb_build_object('id', p_id, 'label', label, 'storagePaths', storage_paths);
end;
$$;

revoke all on function public.admin_hard_delete(text, text, text, timestamptz, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_hard_delete(text, text, text, timestamptz, text, text)
  to service_role;

commit;
