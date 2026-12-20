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
  details_patch jsonb;
  receipts text[];
  matched_count bigint;
  spent numeric;
  other_project text;
  correction_reason text;
  request_headers jsonb;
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

  -- Serialize receipt claims across projects in the same term.
  perform pg_advisory_xact_lock(hashtextextended('project_receipts:' || p_term_id, 0));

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

  details_patch := coalesce(p_patch -> 'details', '{}'::jsonb);
  -- Check saved visibility, so a patch cannot unlock itself by changing
  -- status or publication. A no-op may read back the version for a separate
  -- visibility save without changing the row or writing an audit entry.
  if current.published and coalesce(current.details_public, current.status = 'Completed') then
    if coalesce(p_patch ->> 'name', current.name) is not distinct from current.name
      and coalesce(p_patch ->> 'slug', current.slug) is not distinct from current.slug
      and coalesce(p_patch ->> 'status', current.status) is not distinct from current.status
      and coalesce((p_patch ->> 'published')::boolean, current.published) is not distinct from current.published
      and coalesce(p_patch ->> 'summary', current.summary) is not distinct from current.summary
      and (current.details || details_patch) is not distinct from current.details then
      return next current;
      return;
    end if;

    -- The service role store generates this audit header from the validated
    -- correction action. The ordinary project action does not pass a reason.
    request_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
    correction_reason := regexp_replace(
      coalesce(convert_from(decode(request_headers ->> 'x-admin-reason-b64', 'base64'), 'UTF8'), ''),
      '^[[:space:]]+|[[:space:]]+$', '', 'g'
    );
    if char_length(correction_reason) not between 10 and 500 then
      raise exception 'Use Correct to change public project details with a reason.'
        using errcode = 'PT403', hint = 'project_correction';
    end if;

    -- Serialize authorization with updates to the private settings row.
    perform 1 from public.admin_settings
      where council_id = current.council_id and allow_corrections for share;
    if not found then
      raise exception 'Corrections are turned off in Settings.'
        using errcode = 'PT403', hint = 'project_correction';
    end if;
  end if;

  if details_patch ? 'linkedReceipts' then
    if jsonb_typeof(details_patch -> 'linkedReceipts') <> 'array' then
      raise exception 'Choose up to 50 receipts.' using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
    if jsonb_array_length(details_patch -> 'linkedReceipts') > 50 then
      raise exception 'Choose up to 50 receipts.' using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
    receipts := public.project_receipt_ids(details_patch);
    if cardinality(receipts) <> jsonb_array_length(details_patch -> 'linkedReceipts') or exists (
      select 1 from unnest(receipts) as receipt where char_length(receipt) > 12
    ) then
      raise exception 'Choose receipts from this term’s expense ledger.'
        using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
  elsif details_patch ? 'linkedReceipt' then
    receipts := public.project_receipt_ids(details_patch);
    if jsonb_typeof(details_patch -> 'linkedReceipt') <> 'string'
        or char_length(details_patch ->> 'linkedReceipt') > 12 then
      raise exception 'Choose receipts from this term’s expense ledger.'
        using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
  else
    receipts := public.project_receipt_ids(current.details);
  end if;

  select count(*), coalesce(sum(amount_cents), 0) into matched_count, spent
    from public.expenses where term_id = p_term_id and receipt = any(receipts);

  if details_patch ?| array['linkedReceipts', 'linkedReceipt'] then
    if cardinality(receipts) <> (select count(distinct receipt) from unnest(receipts) as receipt) then
      raise exception 'Choose each receipt only once.' using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
    if matched_count <> cardinality(receipts) then
      raise exception 'Choose receipts from this term’s expense ledger.'
        using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
    select name into other_project from public.projects
      where term_id = p_term_id and id <> p_project_id
        and public.project_receipt_ids(details) && receipts
      order by id limit 1;
    if found then
      raise exception 'A selected receipt is already linked to “%”.', other_project
        using errcode = 'PT422', hint = 'linkedReceipts';
    end if;
  end if;

  merged_details := (coalesce(current.details, '{}'::jsonb) || details_patch) - 'linkedReceipt';
  if current.details ? 'linkedReceipt' or details_patch ?| array['linkedReceipts', 'linkedReceipt'] then
    merged_details := merged_details || jsonb_build_object('linkedReceipts', to_jsonb(receipts));
  end if;
  if details_patch ?| array['linkedReceipts', 'linkedReceipt']
      or (cardinality(receipts) > 0 and matched_count = cardinality(receipts)) then
    merged_details := merged_details || jsonb_build_object('budgetSpentCents', spent);
  end if;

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
