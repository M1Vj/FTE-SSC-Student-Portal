-- Disposable local Supabase PostgreSQL: apply all migrations before this probe.
begin;
insert into public.councils(id, name) values ('fte-ssc', 'FTE SSC') on conflict do nothing;
insert into public.academic_terms(id, council_id, slug, name, academic_year, starts_on, ends_on, publication_status)
values ('TERM-EVT-SQL', 'fte-ssc', 'evt-sql', 'First Semester', '2026-2027', '2026-08-01', '2026-12-31', 'published'),
('TERM-EVT-HIDDEN', 'fte-ssc', 'evt-hidden', 'Second Semester', '2026-2027', '2027-01-01', '2027-05-31', 'draft'),
('TERM-EVT-ARCHIVED', 'fte-ssc', 'evt-archived', 'Second Semester', '2025-2026', '2026-01-01', '2026-05-31', 'archived');
select set_config('request.headers', '{"x-admin-actor":"events@example.test","x-request-id":"evt-sql"}', true);
set local role service_role;
do $$ declare result jsonb; stamp timestamptz; old_stamp timestamptz; payload jsonb;
begin
  payload := '{"termId":"TERM-EVT-SQL","title":"SQL event","slug":"sql-event","date":"2026-10-04","location":"Commons","summary":"Learning workshop","article":[],"images":[{"src":"/images/projects/project-basa-cover.jpg","alt":"Students reading","isCover":true}]}'::jsonb;
  result := public.admin_mutate_event('create', 'EVT-SQL', null, payload);
  if result ->> 'ok' <> 'true' or (result -> 'event' ->> 'published')::boolean then raise exception 'Draft creation failed'; end if;
  stamp := (result -> 'event' ->> 'updated_at')::timestamptz; old_stamp := stamp;
  if public.admin_mutate_event('update', 'EVT-SQL', null, '{"title":"Blind"}') ->> 'code' <> 'invalid_input' then raise exception 'Missing version accepted'; end if;
  result := public.admin_mutate_event('update', 'EVT-SQL', stamp, '{"title":"Updated"}');
  if result ->> 'ok' <> 'true' then raise exception 'Update failed'; end if;
  stamp := (result -> 'event' ->> 'updated_at')::timestamptz;
  if public.admin_mutate_event('update', 'EVT-SQL', old_stamp, '{"title":"Stale"}') ->> 'code' <> 'conflict' then raise exception 'Stale version accepted'; end if;
  update public.academic_terms set ends_on='2026-09-30' where id='TERM-EVT-SQL';
  if public.admin_mutate_event('publish','EVT-SQL',stamp,'{}') ->> 'code' <> 'invalid_input' then raise exception 'Publish ignored changed term dates'; end if;
  update public.academic_terms set ends_on='2026-12-31' where id='TERM-EVT-SQL';
  begin
    perform public.admin_mutate_event('update', 'EVT-SQL', stamp, '{"images":[{"src":"/images/a.jpg","alt":" ","isCover":true}]}');
    raise exception 'Empty alt accepted';
  exception when check_violation then null; end;
  if (select title from public.events where id = 'EVT-SQL') <> 'Updated' or (select count(*) from public.event_images where event_id = 'EVT-SQL') <> 1 then raise exception 'Invalid save was not atomic'; end if;
  begin
    insert into public.event_images(event_id, position, src, alt) values ('EVT-SQL', 12, '/images/a.jpg', 'Thirteenth');
    raise exception '13th image accepted';
  exception when check_violation then null; end;
  begin
    insert into public.event_images(event_id, position, src, alt, is_cover) values ('EVT-SQL', 1, '/images/a.jpg', 'Second cover', true);
    raise exception 'Two covers accepted';
  exception when unique_violation then null; end;
  begin
    update public.event_images set is_cover = false where event_id = 'EVT-SQL';
    set constraints event_images_check_cover immediate;
    raise exception 'Zero covers accepted';
  exception when check_violation then null; end;
  perform public.admin_mutate_event('create', 'EVT-SQL-PUBLIC', null, payload || '{"slug":"public-event"}');
  select updated_at into stamp from public.events where id = 'EVT-SQL-PUBLIC';
  result := public.admin_mutate_event('publish', 'EVT-SQL-PUBLIC', stamp, '{}');
  if result ->> 'ok' <> 'true' then raise exception 'Publish failed'; end if;
  result := public.admin_mutate_event('create', 'EVT-SQL-TERM-HIDDEN', null, payload || '{"termId":"TERM-EVT-HIDDEN","slug":"hidden-term-event","date":"2027-02-01"}');
  if result ->> 'ok' <> 'true' then raise exception 'Hidden-term fixture creation failed'; end if;
  update public.events set published = true where id = 'EVT-SQL-TERM-HIDDEN';
  result := public.admin_mutate_event('create', 'EVT-SQL-TERM-ARCHIVED', null, payload || '{"termId":"TERM-EVT-ARCHIVED","slug":"archived-term-event","date":"2026-03-01"}');
  if result ->> 'ok' <> 'true' then raise exception 'Archived-term fixture creation failed'; end if;
  update public.events set published = true where id = 'EVT-SQL-TERM-ARCHIVED';
end $$;
set local role anon;
do $$ begin
  if exists(select 1 from public.events where id in ('EVT-SQL', 'EVT-SQL-TERM-HIDDEN', 'EVT-SQL-TERM-ARCHIVED')) then raise exception 'Anon read a draft, unpublished or archived term'; end if;
  if exists(select 1 from public.event_images where event_id in ('EVT-SQL', 'EVT-SQL-TERM-HIDDEN', 'EVT-SQL-TERM-ARCHIVED')) then raise exception 'Anon read private images'; end if;
  if (select count(*) from public.events where id = 'EVT-SQL-PUBLIC') <> 1 or (select count(*) from public.event_images where event_id = 'EVT-SQL-PUBLIC') <> 1 then raise exception 'Anon cannot read published event and image'; end if;
  if has_table_privilege('anon', 'public.event_images', 'INSERT') or has_function_privilege('anon', 'public.admin_mutate_event(text,text,timestamptz,jsonb)', 'EXECUTE') then raise exception 'Anon write privilege'; end if;
end $$;
reset role;
-- Losing the audit insert must roll back metadata and gallery replacement.
create function pg_temp.evt_reject_audit() returns trigger language plpgsql as $$ begin raise exception 'EVT simulated audit outage'; end $$;
create trigger evt_audit_outage before insert on public.admin_audit_log for each row execute function pg_temp.evt_reject_audit();
set local role service_role;
do $$ declare stamp timestamptz; begin
  select updated_at into stamp from public.events where id='EVT-SQL';
  begin
    perform public.admin_mutate_event('update','EVT-SQL',stamp,'{"title":"Must roll back","images":[]}');
    raise exception 'Audit outage accepted';
  exception when raise_exception then
    if SQLERRM <> 'EVT simulated audit outage' then raise; end if;
  end;
  if not exists(select 1 from public.events where id='EVT-SQL' and title='Updated' and updated_at=stamp) or (select count(*) from public.event_images where event_id='EVT-SQL')<>1 then raise exception 'Audit outage left partial mutation'; end if;
end $$;
reset role;
drop trigger evt_audit_outage on public.admin_audit_log;
set local role service_role;
do $$ declare stamp timestamptz; result jsonb;
begin
  select updated_at into stamp from public.events where id = 'EVT-SQL';
  if public.admin_mutate_event('delete', 'EVT-SQL', stamp, '{}') ->> 'code' <> 'invalid_input' then raise exception 'Reasonless delete accepted'; end if;
  perform set_config('request.headers', '{"x-admin-actor":"events@example.test","x-request-id":"evt-delete","x-admin-reason-b64":"RHVwbGljYXRlIGV2ZW50IGVudGVyZWQgYnkgbWlzdGFrZS4="}', true);
  result := public.admin_mutate_event('delete', 'EVT-SQL', stamp, '{}');
  if result ->> 'ok' <> 'true' or exists(select 1 from public.events where id = 'EVT-SQL') or exists(select 1 from public.event_images where event_id = 'EVT-SQL') then raise exception 'Delete failed'; end if;
  if not exists(select 1 from public.admin_audit_log where entity_id = 'EVT-SQL' and action = 'event.delete' and reason = 'Duplicate event entered by mistake.' and actor = 'events@example.test' and "before" -> 'event_images' is not null) then raise exception 'Deletion audit missing'; end if;
end $$;
rollback;
select 'EVT SQL matrix passed: versions, atomic images, alt, cap, cover, anon, publication, delete audit';
