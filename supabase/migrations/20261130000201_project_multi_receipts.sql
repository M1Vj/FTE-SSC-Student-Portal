create or replace function public.project_receipt_ids(p_details jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_details -> 'linkedReceipts') = 'array' then array(
      select entry #>> '{}' from jsonb_array_elements(p_details -> 'linkedReceipts') as entry
      where jsonb_typeof(entry) = 'string' and btrim(entry #>> '{}') <> ''
    )
    when jsonb_typeof(p_details -> 'linkedReceipt') = 'string'
      and btrim(p_details ->> 'linkedReceipt') <> '' then array[p_details ->> 'linkedReceipt']
    else array[]::text[]
  end;
$$;

revoke all on function public.project_receipt_ids(jsonb)
  from public, anon, authenticated, service_role;

with legacy_projects as (
  select id, term_id, public.project_receipt_ids(details) as receipts
    from public.projects where details ? 'linkedReceipt'
)
update public.projects as project
set details = (project.details - 'linkedReceipt')
    || jsonb_build_object('linkedReceipts', to_jsonb(legacy.receipts))
    || coalesce((
      select jsonb_build_object('budgetSpentCents', sum(expense.amount_cents))
        from public.expenses as expense
        where expense.term_id = legacy.term_id and expense.receipt = any(legacy.receipts)
        having count(*) > 0 and count(*) = cardinality(legacy.receipts)
    ), '{}'::jsonb)
from legacy_projects as legacy where project.id = legacy.id;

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
  if cardinality(public.project_receipt_ids(current.details)) > 0 then
    return;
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

create or replace function public.sync_project_receipt_spend()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('project_receipts:' || new.term_id, 0));
  update public.projects as project
    set details = project.details || jsonb_build_object('budgetSpentCents', (
      select sum(expense.amount_cents)
        from public.expenses as expense
        where expense.term_id = new.term_id
          and expense.receipt = any(public.project_receipt_ids(project.details))
    ))
    where project.term_id = new.term_id
      and new.receipt = any(public.project_receipt_ids(project.details));
  return new;
end;
$$;

revoke all on function public.sync_project_receipt_spend()
  from public, anon, authenticated, service_role;

drop trigger if exists expenses_sync_project_receipt_spend on public.expenses;
create trigger expenses_sync_project_receipt_spend
  after update of amount_cents on public.expenses
  for each row when (old.amount_cents is distinct from new.amount_cents)
  execute function public.sync_project_receipt_spend();
