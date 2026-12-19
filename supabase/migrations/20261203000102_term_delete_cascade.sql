begin;

create or replace function public.admin_hard_delete_stage2_rows(
  p_kind text, p_id uuid, parent_id uuid, target_data jsonb
) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  audit_prior text;
  proof_paths text[] := array[]::text[];
  media_paths text[] := array[]::text[];
  excuse_paths text[] := array[]::text[];
begin
  if p_kind in ('payable', 'payment_submission') then
    if p_kind = 'payable' then
      perform 1 from public.council_payment_submissions where payable_id = p_id for update;
    end if;
    audit_prior := current_setting('fte.hard_delete_payment_audit', true);
    perform set_config('fte.hard_delete_payment_audit', 'on', true);
    with purged as (
      delete from public.council_payment_audit
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and submission_id = p_id)
        returning detail
    )
    select coalesce(array_agg(path), array[]::text[]) into media_paths
      from purged
      cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
      cross join lateral public.admin_payable_media_paths(snapshots.config) as path
      where p_kind = 'payable';
    perform set_config('fte.hard_delete_payment_audit', coalesce(audit_prior, 'off'), true);

    delete from public.council_payment_email_deliveries
      where submission_id in (select id from public.council_payment_submissions
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and id = p_id));
    with purged as (
      delete from public.council_payment_submissions
        where (p_kind = 'payable' and payable_id = p_id)
          or (p_kind = 'payment_submission' and id = p_id)
        returning data
    )
    select coalesce(array_agg(data ->> 'proofPath'), array[]::text[]),
      media_paths || coalesce(array_agg(data -> 'method' ->> 'qrUrl')
        filter (where p_kind = 'payable'), array[]::text[])
      into proof_paths, media_paths from purged;
    if p_kind = 'payable' then
      media_paths := media_paths || array(select public.admin_payable_media_paths(target_data));
      delete from public.council_payment_collection_records where payable_id = p_id;
      delete from public.council_payables where id = p_id;
    end if;
    proof_paths := array(select distinct path from unnest(proof_paths) as path
      where nullif(path, '') is not null and not exists (
        select 1 from public.council_payment_submissions where data ->> 'proofPath' = path
      ));
    delete from public.council_payment_proof_observations where path = any(proof_paths);
    media_paths := array(select distinct candidate.path from unnest(media_paths) as candidate(path)
      where nullif(candidate.path, '') is not null
        and not exists (select 1 from public.council_payables payable
          cross join lateral public.admin_payable_media_paths(payable.config) as ref
          where ref = candidate.path)
        and not exists (select 1 from public.council_payment_submissions
          where data -> 'method' ->> 'qrUrl' = candidate.path)
        and not exists (select 1 from public.council_payment_audit
          cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
          cross join lateral public.admin_payable_media_paths(snapshots.config) as ref
          where ref = candidate.path)
        and not exists (select 1 from public.admin_hard_delete_media_refs ref
          where ref.path = candidate.path)
    );
  else
    with purged as (
      delete from public.event_attendance_audit
        where event_id = parent_id and (p_kind = 'attendance_event'
          or (action like 'excuse-%' and snapshot ->> 'id' = p_id::text))
        returning action, snapshot
    )
    select coalesce(array_agg(coalesce(snapshot -> 'attachment' ->> 'key',
      case when action = 'excuse-attachment-purge'
        then parent_id::text || '/' || (snapshot ->> 'id') end)), array[]::text[])
      into excuse_paths from purged where action like 'excuse-%';

    with purged as (
      delete from public.event_attendance_excuses
        where event_id = parent_id and (p_kind = 'attendance_event' or id = p_id)
        returning data
    )
    select excuse_paths || coalesce(array_agg(data -> 'attachment' ->> 'key'), array[]::text[])
      into excuse_paths from purged;
    if p_kind = 'attendance_event' then
      delete from public.event_attendance_attempts where event_id = p_id;
      delete from public.event_attendance_records where event_id = p_id;
      delete from public.event_attendance_prepared_devices where event_id = p_id;
      delete from public.event_attendance_registration_limits where event_id = p_id;
      delete from public.event_attendance_registrations where event_id = p_id;
      delete from public.event_attendance_events where id = p_id;
    end if;
    excuse_paths := array(select distinct path from unnest(excuse_paths) as path
      where nullif(path, '') is not null and not exists (
        select 1 from public.event_attendance_excuses where data -> 'attachment' ->> 'key' = path
      ));
  end if;

  return media_paths
    || array(select 'council-payment-proofs/' || path from unnest(proof_paths) as path)
    || array(select 'event-attendance-excuses/' || path from unnest(excuse_paths) as path);
end;
$$;

revoke all on function public.admin_hard_delete_stage2_rows(text, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.guard_council_payment_audit_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if TG_OP = 'DELETE' and current_setting('fte.hard_delete_payment_audit', true) = 'on'
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
        where oid = to_regprocedure('public.admin_hard_delete_stage2_rows(text,uuid,uuid,jsonb)')
    )
  then
    return OLD;
  end if;
  raise exception 'admin_audit_log is append-only';
end;
$$;

create or replace function public.admin_hard_delete_stage2(
  p_kind text,
  p_id uuid,
  p_expected_version integer,
  p_confirmation text,
  p_actor text,
  p_reason text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  parent_id uuid;
  target_data jsonb;
  target_label text;
  target_version integer;
  storage_paths jsonb;
begin
  if nullif(btrim(p_actor), '') is null or p_id is null or p_confirmation is null
    or coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'Provide an item, confirmation and a reason of 10 to 500 characters.' using errcode = 'PT422';
  end if;

  case p_kind
    when 'payable' then
      perform pg_advisory_xact_lock(hashtextextended('fte-ssc:hard-delete-payment', 0));
      select config, config ->> 'title', version into target_data, target_label, target_version
        from public.council_payables where id = p_id for update;
    when 'payment_submission' then
      perform pg_advisory_xact_lock(hashtextextended('fte-ssc:hard-delete-payment', 0));
      perform 1 from public.council_payables where id = (
        select payable_id from public.council_payment_submissions where id = p_id
      ) for update;
      select data, reference, version, payable_id
        into target_data, target_label, target_version, parent_id
        from public.council_payment_submissions where id = p_id for update;
    when 'attendance_event' then
      select data, data ->> 'title', revision into target_data, target_label, target_version
        from public.event_attendance_events where id = p_id for update;
      parent_id := p_id;
    when 'attendance_excuse' then
      perform 1 from public.event_attendance_events where id = (
        select event_id from public.event_attendance_excuses where id = p_id
      ) for update;
      select data, coalesce(data -> 'student' ->> 'name', student_id),
        (data ->> 'revision')::integer, event_id
        into target_data, target_label, target_version, parent_id
        from public.event_attendance_excuses where id = p_id for update;
    else
      raise exception 'Choose a deletable item.' using errcode = 'PT422';
  end case;

  if target_data is null then
    raise exception 'This item was not found.' using errcode = 'PT404';
  end if;
  target_label := coalesce(nullif(target_label, ''), 'DELETE');
  if target_label is distinct from p_confirmation then
    raise exception 'The confirmation does not match this item.' using errcode = 'PT422';
  end if;
  if p_expected_version is null or target_version is distinct from p_expected_version then
    raise exception 'Someone changed this item. Reload and review.' using errcode = 'PT409';
  end if;

  select coalesce(jsonb_agg(path order by path), '[]'::jsonb) into storage_paths
    from unnest(public.admin_hard_delete_stage2_rows(p_kind, p_id, parent_id, target_data)) as path;

  insert into public.admin_tombstones (entity_kind, entity_id, label, actor, reason)
    values (p_kind, p_id::text, target_label, btrim(p_actor), btrim(p_reason));

  return jsonb_build_object('id', p_id, 'label', target_label, 'storagePaths', storage_paths);
end;
$$;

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
  clearance_term_prior text;
  deleted_message_ids text[];
  historical_paths text[];
  record_path text;
  competing_paths text[];
  linked_source record;
  shared_attendance_ids text[];
  shared_payable_ids text[];
  stage2_paths text[] := array[]::text[];
  removed_student_ids text[];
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
    perform pg_advisory_xact_lock(hashtextextended('fte-ssc:hard-delete-payment', 0));
    lock table public.council_payables in share row exclusive mode;
    lock table public.academic_terms, public.event_attendance_events, public.events in row exclusive mode;
    lock table public.clearance_configuration_heads, public.clearance_configuration_history,
      public.clearance_template_versions in share mode;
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
    perform 1 from public.clearance_roster_revision where singleton for update;
    foreach cascade_table in array array['events', 'expenses', 'projects', 'officers',
      'meetings', 'official_records', 'finance_documents', 'reports',
      'clearance_configuration_heads', 'clearance_template_versions', 'clearance_cases',
      'clearance_office_requests', 'clearance_roster_plans', 'clearance_roster_import_receipts'] loop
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
    update public.projects project
      set details = public.admin_hard_delete_project_details(project.details, p_kind, p_id)
      where project.term_id = target_term
        and project.details is distinct from public.admin_hard_delete_project_details(project.details, p_kind, p_id);
  elsif p_kind = 'record' then
    -- Keep known alternate paths and ambiguous links owned by another catalog.
    record_path := coalesce(public.legacy_project_document_normalize_path(target_row ->> 'file_path'),
      case when p_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
        then '/documents/' || p_id || '.pdf' end);
    competing_paths := public.legacy_project_document_competing_paths(target_term, p_id, 'official_records');
    update public.projects project
      set details = public.admin_hard_delete_project_details(
        project.details, p_kind, p_id, record_path, competing_paths)
      where project.council_id = 'fte-ssc' and project.term_id = target_term
        and project.details -> 'documents' @> jsonb_build_array(jsonb_build_object('id', p_id))
        and project.details is distinct from public.admin_hard_delete_project_details(
          project.details, p_kind, p_id, record_path, competing_paths);
  end if;

  begin
    if p_kind = 'term' then
      with surviving_templates as (
        select version.definition as doc
        from public.clearance_template_versions version
        join public.academic_terms term on term.id = version.term_id and term.id <> p_id
        union all
        select template.doc
        from public.clearance_configuration_history history
        join public.academic_terms term on term.id = history.term_id and term.id <> p_id
        cross join lateral (
          select jsonb_path_query(history.state, '$.versions[*].draft.template')
          union all
          select jsonb_path_query(history.state, '$.approvals[*].template')
        ) as template(doc)
      ), refs as (
        select source.ref
        from surviving_templates template
        cross join lateral (
          select jsonb_path_query(template.doc, '$.requirements[*]')
          union all
          select jsonb_path_query(template.doc, '$.sourcePlan.bindings[*]')
        ) as source(ref)
      )
      select coalesce(array_agg(distinct lower(ref ->> 'sourceId'))
          filter (where ref ->> 'kind' = 'attendance' and ref ->> 'sourceId' is not null), array[]::text[]),
        coalesce(array_agg(distinct lower(ref ->> 'sourceId'))
          filter (where ref ->> 'kind' = 'payment' and ref ->> 'sourceId' is not null), array[]::text[])
        into shared_attendance_ids, shared_payable_ids
        from refs;

      for linked_source in
        select attendance.id, attendance.data
        from public.event_attendance_events attendance
        join public.events event on event.id = attendance.public_event_id and event.term_id = p_id
        where not (attendance.id::text = any(shared_attendance_ids))
        order by attendance.id for update of attendance
      loop
        stage2_paths := stage2_paths || public.admin_hard_delete_stage2_rows(
          'attendance_event', linked_source.id, linked_source.id, linked_source.data);
      end loop;

      clearance_term_prior := current_setting('fte.hard_delete_clearance_term', true);
      perform set_config('fte.hard_delete_clearance_term', p_id, true);

      delete from public.clearance_request_resolutions resolution using public.clearance_cases clearance_case
        where resolution.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_request_fences fence using public.clearance_cases clearance_case
        where fence.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_case_audit audit using public.clearance_cases clearance_case
        where audit.case_id = clearance_case.id and clearance_case.term_id = p_id;
      delete from public.clearance_cases where term_id = p_id;
      delete from public.clearance_template_versions where term_id = p_id;
      delete from public.clearance_configuration_history where term_id = p_id;
      delete from public.clearance_configuration_heads where term_id = p_id;
      delete from public.clearance_initialization_receipts where term_id = p_id;

      delete from public.clearance_office_audit audit using public.clearance_office_requests request
        where audit.request_id = request.request_id and request.term_id = p_id;
      delete from public.clearance_office_requests where term_id = p_id;
      delete from public.clearance_office_precancellations where term_id = p_id;
      delete from public.clearance_office_management_grants where term_id = p_id;
      delete from public.clearance_payment_policy_approvals where term_id = p_id;
      delete from public.clearance_term_policies where term_id = p_id;

      delete from public.clearance_roster_import_audit where term_id = p_id;
      delete from public.clearance_roster_import_receipts where term_id = p_id;
      delete from public.clearance_roster_plan_audit where term_id = p_id;
      delete from public.clearance_roster_plans where term_id = p_id;
      delete from public.clearance_roster_recovery_journal where term_id = p_id;
      with removed as (delete from public.clearance_roster_memberships where term_id = p_id returning student_id)
      select array_agg(student_id) into removed_student_ids from removed;
      if removed_student_ids is not null then
        update public.clearance_roster_revision set revision = revision + 1 where singleton;
      end if;
      delete from public.clearance_roster_import_grants where term_id = p_id;
      delete from public.clearance_access_grants where term_id = p_id;
      delete from public.clearance_roster_identities identity
        where identity.student_id = any(removed_student_ids)
          and not exists (select 1 from public.clearance_roster_memberships membership
            where membership.student_id = identity.student_id)
          and not exists (select 1 from public.clearance_cases clearance_case
            where upper(btrim(clearance_case.student_id)) = identity.student_id)
          and not exists (select 1 from public.clearance_access_grants grant_row
            where grant_row.subject like 'env:%'
              and upper(substring(grant_row.subject from 5)) = identity.student_id)
          and not exists (select 1 from public.clearance_roster_import_grants grant_row
            where upper(grant_row.subject) in (identity.student_id, 'ENV:' || identity.student_id));

      delete from public.admin_deletion_approvals where term_id = p_id;
      with deleted_messages as (delete from public.messages where term_id = p_id returning id)
      select array_agg(id) into deleted_message_ids from deleted_messages;
      perform set_config('fte.hard_delete_clearance_term', coalesce(clearance_term_prior, ''), true);
    end if;
    execute format(
      'delete from public.%I target where target.council_id = ''fte-ssc'' and target.%I = $1%s',
      target_table, key_column, coalesce(scope_prefix, '')
    ) using p_id, p_term_id;
    if p_kind = 'term' then
      update public.council_payables payable set config = payable.config - array['termId', 'councilId']
        where payable.config ->> 'termId' = p_id and payable.id::text = any(shared_payable_ids);
      for linked_source in
        select payable.id, payable.config
        from public.council_payables payable where payable.config ->> 'termId' = p_id
        order by payable.id for update
      loop
        stage2_paths := stage2_paths || public.admin_hard_delete_stage2_rows(
          'payable', linked_source.id, null, linked_source.config);
      end loop;
    end if;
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
      or (p_kind = 'term' and audit.entity_type in ('message', 'messages')
        and audit.entity_id = any(deleted_message_ids))
      or (p_kind = 'term' and audit.entity_type in (
        'event', 'events', 'expense', 'expenses', 'project', 'projects', 'officer', 'officers',
        'meeting', 'meetings', 'meeting_attendance', 'attendance', 'record', 'official_record',
        'official_records', 'finance_document', 'finance_documents', 'report', 'reports', 'term_funds',
        'message', 'messages'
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
    -- Project history can hold a different term in each snapshot.
    with cleaned as (
      select audit.id,
        case when jsonb_typeof(audit."before" -> 'details') = 'object'
          and (p_kind = 'expense' or (audit."before" ->> 'term_id' = target_term
            and coalesce(audit."before" ->> 'council_id', 'fte-ssc') = 'fte-ssc'))
          then jsonb_set(audit."before", '{details}', public.admin_hard_delete_project_details(
            audit."before" -> 'details', p_kind, p_id, record_path, competing_paths))
          else audit."before" end as before_value,
        case when jsonb_typeof(audit."after" -> 'details') = 'object'
          and (p_kind = 'expense' or (audit."after" ->> 'term_id' = target_term
            and coalesce(audit."after" ->> 'council_id', 'fte-ssc') = 'fte-ssc'))
          then jsonb_set(audit."after", '{details}', public.admin_hard_delete_project_details(
            audit."after" -> 'details', p_kind, p_id, record_path, competing_paths))
          else audit."after" end as after_value
      from public.admin_audit_log audit
      where audit.entity_type in ('project', 'projects')
        and (coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = target_term
          or (p_kind = 'record' and audit."before" ->> 'term_id' = target_term))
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
    from (select distinct unnest(candidate_paths || historical_paths || stage2_paths) as object_path) as candidate
    where not exists (select 1 from public.admin_hard_delete_media_refs ref where ref.path = candidate.object_path)
      and (p_kind <> 'term' or (
        (candidate.object_path = any(stage2_paths) or (
          candidate.object_path not like 'council-payment-proofs/%'
          and candidate.object_path not like 'event-attendance-excuses/%'
        ))
        and not exists (select 1 from public.council_payables payable
          cross join lateral public.admin_payable_media_paths(payable.config) as ref
          where ref = candidate.object_path)
        and not exists (select 1 from public.council_payment_submissions
          where data -> 'method' ->> 'qrUrl' = candidate.object_path)
        and not exists (select 1 from public.council_payment_audit
          cross join lateral (values (detail -> 'before'), (detail -> 'after')) as snapshots(config)
          cross join lateral public.admin_payable_media_paths(snapshots.config) as ref
          where ref = candidate.object_path)
      ));
  return jsonb_build_object('id', p_id, 'label', label, 'storagePaths', storage_paths);
end;
$$;

create or replace function public.clearance_configuration_immutable() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE'
    and nullif(current_setting('fte.hard_delete_clearance_term', true), '') is not null
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
        where oid = 'public.admin_hard_delete(text,text,text,timestamptz,text,text)'::regprocedure
    )
  then
    if old.term_id = current_setting('fte.hard_delete_clearance_term', true) then
      return old;
    end if;
  end if;
  raise exception 'Configuration history is immutable';
end;
$$;

create or replace function public.clearance_immutable_resolution() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE'
    and nullif(current_setting('fte.hard_delete_clearance_term', true), '') is not null
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
        where oid = 'public.admin_hard_delete(text,text,text,timestamptz,text,text)'::regprocedure
    )
  then
    if exists (select 1 from public.clearance_cases
      where id = old.case_id and term_id = current_setting('fte.hard_delete_clearance_term', true))
    then
      return old;
    end if;
  end if;
  raise exception 'Clearance request resolution history is immutable.' using errcode = '55000';
end;
$$;

create or replace function public.clearance_office_audit_immutable() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE'
    and nullif(current_setting('fte.hard_delete_clearance_term', true), '') is not null
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
        where oid = 'public.admin_hard_delete(text,text,text,timestamptz,text,text)'::regprocedure
    )
  then
    return null;
  end if;
  raise exception 'Office administration audit is immutable';
end;
$$;

commit;
