-- Public display taxonomies use stable identifiers; existing records are not rewritten.
alter table public.site_settings add column if not exists option_lists jsonb not null default
'{"financeCategories":[{"value":"Learning facilities","label":"Learning facilities","archived":false},{"value":"Student support","label":"Student support","archived":false},{"value":"Student engagement","label":"Student engagement","archived":false},{"value":"Operations","label":"Operations","archived":false},{"value":"Training","label":"Training","archived":false},{"value":"Communications","label":"Communications","archived":false},{"value":"Student services","label":"Student services","archived":false},{"value":"Community engagement","label":"Community engagement","archived":false}],"documentTypes":[{"value":"Executive Order","label":"Executive Order","archived":false},{"value":"Minutes","label":"Minutes","archived":false},{"value":"Memorandum","label":"Memorandum","archived":false}],"meetingTypes":[{"value":"Regular","label":"Regular","archived":false},{"value":"Special","label":"Special","archived":false},{"value":"Committee","label":"Committee","archived":false}]}'::jsonb;

-- Keep every value already stored in live records selectable.
update public.site_settings s set option_lists = jsonb_build_object(
  'financeCategories', (s.option_lists -> 'financeCategories') || coalesce((
    select jsonb_agg(jsonb_build_object('value', d.v, 'label', d.v, 'archived', false) order by d.v)
    from (select distinct e.category as v from public.expenses e
      where e.council_id = s.council_id and coalesce(btrim(e.category), '') <> '') d
    where not exists (select 1 from jsonb_array_elements(s.option_lists -> 'financeCategories') x
      where x ->> 'value' = d.v)), '[]'::jsonb),
  'documentTypes', (s.option_lists -> 'documentTypes') || coalesce((
    select jsonb_agg(jsonb_build_object('value', d.v, 'label', d.v, 'archived', false) order by d.v)
    from (select distinct r.type as v from public.official_records r
      where r.council_id = s.council_id and coalesce(btrim(r.type), '') <> '') d
    where not exists (select 1 from jsonb_array_elements(s.option_lists -> 'documentTypes') x
      where x ->> 'value' = d.v)), '[]'::jsonb),
  'meetingTypes', (s.option_lists -> 'meetingTypes') || coalesce((
    select jsonb_agg(jsonb_build_object('value', d.v, 'label', d.v, 'archived', false) order by d.v)
    from (select distinct m.meeting_type as v from public.meetings m
      where m.council_id = s.council_id and coalesce(btrim(m.meeting_type), '') <> '') d
    where not exists (select 1 from jsonb_array_elements(s.option_lists -> 'meetingTypes') x
      where x ->> 'value' = d.v)), '[]'::jsonb));

create or replace function public.valid_option_lists(lists jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare k text; items jsonb; item jsonb; labels text[]; vals text[]; active_count integer;
begin
  if jsonb_typeof(lists) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(lists)) <> 3 then return false; end if;
  foreach k in array array['financeCategories','documentTypes','meetingTypes'] loop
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

alter table public.site_settings add constraint site_settings_option_lists_valid
  check (public.valid_option_lists(option_lists));

create or replace function public.guard_option_list_changes()
returns trigger language plpgsql set search_path = '' as $$
declare k text; item jsonb; old_item jsonb; used boolean;
begin
  if new.option_lists is not distinct from old.option_lists then return new; end if;
  if not public.valid_option_lists(new.option_lists) then raise exception 'Invalid option lists'; end if;
  foreach k in array array['financeCategories','documentTypes','meetingTypes'] loop
    for old_item in select value from jsonb_array_elements(old.option_lists->k) loop
      if not exists (select 1 from jsonb_array_elements(new.option_lists->k) x where x->>'value' = old_item->>'value') then
        if k = 'financeCategories' then
          select exists(select 1 from public.expenses where council_id = old.council_id and category = old_item->>'value') into used;
        elsif k = 'documentTypes' then
          select exists(select 1 from public.official_records where council_id = old.council_id and type = old_item->>'value') into used;
        else
          select exists(select 1 from public.meetings where council_id = old.council_id and meeting_type = old_item->>'value') into used;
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

create trigger site_settings_option_lists_guard before update of option_lists on public.site_settings
  for each row execute function public.guard_option_list_changes();

-- site_settings already grants public SELECT and service-role writes under its
-- council policy. No role grants, RLS policies or private settings are changed.
revoke all on function public.guard_option_list_changes() from public;
comment on column public.site_settings.option_lists is 'Ordered public labels with stable values and archive state for finance, document and meeting choices.';
