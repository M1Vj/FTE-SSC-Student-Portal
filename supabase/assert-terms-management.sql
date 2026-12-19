-- Run on the locally seeded rehearsal database. Assertions roll back fixtures.
begin;
set local request.headers = '{"x-admin-actor":"terms-local-test","x-request-id":"terms-local-test","x-admin-reason-b64":"Q2xvc2VkIGNvdW5jaWwgdGVybQ=="}';
do $$
declare result jsonb; version timestamptz; stale timestamptz; previous text; item record;
begin
 select id into previous from public.academic_terms where is_current and council_id='fte-ssc';
 result := public.admin_manage_term('create','TERM-2038-2039-FIRST',null,'{"academic_year":"2038-2039","name":"First Semester","label":"Terms SQL fixture","starts_on":"2038-08-01","ends_on":"2038-12-01","opening_cents":0}');
 if result->>'ok' <> 'true' or result->'data'->>'publication_status' <> 'draft' then raise exception 'create draft failed: %',result; end if;
 version := (result->'data'->>'updated_at')::timestamptz; stale := version;
 result := public.admin_manage_term('current','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'false' then raise exception 'draft became current'; end if;
 result := public.admin_manage_term('publish','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'true' then raise exception 'publish failed: %',result; end if;
 version := (result->'data'->>'updated_at')::timestamptz;
 result := public.admin_manage_term('current','TERM-2038-2039-FIRST',stale);
 if result->>'code' <> 'conflict' then raise exception 'stale version accepted'; end if;
 result := public.admin_manage_term('current','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'true' then raise exception 'switch failed: %',result; end if;
 version := (result->'data'->>'updated_at')::timestamptz;
 if (select count(*) from public.academic_terms where is_current and council_id='fte-ssc') <> 1 then raise exception 'current pointer not unique'; end if;
 result := public.admin_manage_term('archive','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'false' then raise exception 'current archived'; end if;
 select updated_at into version from public.academic_terms where id=previous;
 result := public.admin_manage_term('current',previous,version);
 if result->>'ok' <> 'true' then raise exception 'restore original current failed'; end if;
 select updated_at into version from public.academic_terms where id='TERM-2038-2039-FIRST';
 result := public.admin_manage_term('archive','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'true' or result->'data'->>'publication_status'<>'archived' then raise exception 'archive failed: %',result; end if;
 version := (result->'data'->>'updated_at')::timestamptz;
 result := public.admin_manage_term('restore','TERM-2038-2039-FIRST',version);
 if result->>'ok' <> 'true' or result->'data'->>'publication_status'<>'published' then raise exception 'restore failed'; end if;
 if not exists(select 1 from public.admin_audit_log where entity_id='TERM-2038-2039-FIRST' and reason='Closed council term') then raise exception 'audit reason missing'; end if;
end $$;

-- Archive a populated published term. Every existing child is hidden by RLS.
update public.academic_terms set publication_status='archived' where id='TERM-2025-2026-SECOND';
set local role anon;
do $$
declare item text; amount bigint;
begin
 if exists(select 1 from public.academic_terms where id in ('TERM-2025-2026-SECOND','TERM-2025-2026-MIDYEAR')) then raise exception 'anon can read archived terms'; end if;
 if not exists(select 1 from public.academic_terms where is_current) then raise exception 'anon cannot read current published term'; end if;
 foreach item in array array['projects','expenses','events','officers','meetings','finance_documents','official_records','reports'] loop
  execute format('select count(*) from public.%I where term_id in (''TERM-2025-2026-SECOND'',''TERM-2025-2026-MIDYEAR'')',item) into amount;
  if amount <> 0 then raise exception 'anon can read archived %',item; end if;
 end loop;
 if has_function_privilege('anon','public.admin_manage_term(text,text,timestamptz,jsonb)','EXECUTE') then raise exception 'anon can manage terms'; end if;
end $$;
reset role;
update public.academic_terms set publication_status='published' where id='TERM-2025-2026-SECOND';
set local role anon;
do $$ begin
 if not exists(select 1 from public.academic_terms where id='TERM-2025-2026-SECOND') then raise exception 'restored term remains hidden'; end if;
 if not exists(select 1 from public.expenses where term_id='TERM-2025-2026-SECOND') then raise exception 'restored child remains hidden'; end if;
end $$;
reset role;
rollback;
select 'TERMS anon visibility, lifecycle, CAS, current switch and audit PASS' as receipt;
