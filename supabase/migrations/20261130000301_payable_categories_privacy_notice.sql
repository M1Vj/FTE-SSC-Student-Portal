begin;

alter table public.site_settings
  add column attendance_privacy_notice jsonb not null default '{
    "version": "2026.1",
    "controller": "FTE Supreme Student Council, Visayas State University",
    "contact": "Contact the FTE SSC office or its official email listed on this portal.",
    "purposes": "We use student and roster details to record event attendance, verify eligibility, and calculate fines and clearance status.",
    "retention": "We keep the records through the end of the academic year plus one year, then delete them.",
    "basis": "consent",
    "authority": "We ask for your consent under the Data Privacy Act of 2012 (RA 10173). The council constitution governs attendance. Contact the FTE SSC office to ask about your rights or withdraw consent.",
    "recipients": "Authorized FTE SSC officers and the college office for clearance only."
  }'::jsonb;

create or replace function public.valid_option_lists(lists jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare k text; items jsonb; item jsonb; labels text[]; vals text[]; active_count integer;
begin
  if jsonb_typeof(lists) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(lists)) <> 4 then return false; end if;
  foreach k in array array['financeCategories','documentTypes','meetingTypes','payableCategories'] loop
    items := lists -> k;
    if jsonb_typeof(items) is distinct from 'array' then return false; end if;
    if jsonb_array_length(items) not between 1 and 100 then return false; end if;
    labels := array[]::text[]; vals := array[]::text[]; active_count := 0;
    for item in select value from jsonb_array_elements(items) loop
      if jsonb_typeof(item) is distinct from 'object' then return false; end if;
      if (select count(*) from jsonb_object_keys(item)) <> 3
        or jsonb_typeof(item->'value') is distinct from 'string'
        or jsonb_typeof(item->'label') is distinct from 'string'
        or jsonb_typeof(item->'archived') is distinct from 'boolean' then return false; end if;
      if length(item->>'value') not between 1 and 40
        or item->>'value' <> btrim(item->>'value')
        or length(btrim(item->>'label')) not between 1 and 40
        or ((item->>'value') || (item->>'label')) ~ '[<>[:cntrl:]]'
        or ((item->>'value') || (item->>'label')) ~* 'javascript:' then return false; end if;
      if lower(btrim(item->>'label')) = any(labels) or item->>'value' = any(vals) then return false; end if;
      labels := array_append(labels, lower(btrim(item->>'label')));
      vals := array_append(vals, item->>'value');
      if (item->>'archived')::boolean = false then active_count := active_count + 1; end if;
    end loop;
    if active_count = 0 then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.guard_option_list_changes()
returns trigger language plpgsql set search_path = '' as $$
declare k text; item jsonb; old_item jsonb; used boolean;
begin
  if new.option_lists is not distinct from old.option_lists then return new; end if;
  if not public.valid_option_lists(new.option_lists) then raise exception 'Invalid option lists'; end if;
  foreach k in array array['financeCategories','documentTypes','meetingTypes','payableCategories'] loop
    for old_item in select value from jsonb_array_elements(old.option_lists->k) loop
      if not exists (select 1 from jsonb_array_elements(new.option_lists->k) x where x->>'value' = old_item->>'value') then
        if k = 'financeCategories' then
          select exists(select 1 from public.expenses where council_id = old.council_id and category = old_item->>'value') into used;
        elsif k = 'documentTypes' then
          select exists(select 1 from public.official_records where council_id = old.council_id and type = old_item->>'value') into used;
        elsif k = 'meetingTypes' then
          select exists(select 1 from public.meetings where council_id = old.council_id and meeting_type = old_item->>'value') into used;
        else
          select exists(select 1 from public.council_payables where config->>'category' = old_item->>'value') into used;
        end if;
        if used then raise exception 'Archive used options instead of removing them'; end if;
      end if;
    end loop;
    for item in select value from jsonb_array_elements(new.option_lists->k) loop
      if not exists (select 1 from jsonb_array_elements(old.option_lists->k) x where x->>'value' = item->>'value')
        and item->>'value' <> btrim(item->>'label') then raise exception 'New values must match their label'; end if;
    end loop;
  end loop;
  return new;
end $$;

do $$
declare defaults jsonb; payable jsonb;
begin
  select jsonb_agg(jsonb_build_object('value', label, 'label', label, 'archived', false) order by position)
    into payable
    from unnest(array['Contributions','Apparel','Clearance','Events','Fines','Membership','Donation','Other'])
      with ordinality as categories(label, position);

  update public.site_settings
    set option_lists = option_lists || jsonb_build_object('payableCategories', payable)
    where not (option_lists ? 'payableCategories');

  execute (
    select 'select ' || column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'site_settings' and column_name = 'option_lists'
  ) into defaults;
  defaults := defaults || jsonb_build_object('payableCategories', payable);
  execute format('alter table public.site_settings alter column option_lists set default %L::jsonb', defaults);
end $$;

comment on column public.site_settings.option_lists is 'Ordered public labels with stable values and archive state for finance, document, meeting and payable choices.';
comment on column public.site_settings.attendance_privacy_notice is 'Default public notice copied into new attendance event drafts.';

commit;
