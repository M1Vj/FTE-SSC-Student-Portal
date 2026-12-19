-- Local rehearsal only. Term lifecycle, transactional current pointer and CAS.
-- Owner decision 2026-10-04: archived terms and their children are hidden publicly.
-- The original 20260926000002_rls.sql design note remains historical.
begin;
alter table public.academic_terms add column if not exists label text not null default '';
alter table public.academic_terms add column if not exists updated_at timestamptz not null default now();
alter table public.academic_terms drop constraint if exists academic_terms_publication_status_check;
alter table public.academic_terms add constraint academic_terms_publication_status_check check (publication_status in ('draft', 'published', 'archived'));
alter table public.academic_terms alter column publication_status set default 'draft';
alter table public.academic_terms drop constraint if exists academic_terms_current_published;
alter table public.academic_terms add constraint academic_terms_current_published check (not is_current or publication_status = 'published');
drop trigger if exists academic_terms_touch_updated_at on public.academic_terms;
create trigger academic_terms_touch_updated_at before update on public.academic_terms for each row execute function public.touch_updated_at();
drop trigger if exists academic_terms_admin_audit on public.academic_terms;
create trigger academic_terms_admin_audit after insert or update on public.academic_terms for each row execute function public.capture_admin_audit();

drop policy if exists public_read_published_terms on public.academic_terms;
create policy public_read_published_terms on public.academic_terms for select to anon, authenticated using (publication_status = 'published');
-- Child policies retain their own publication rules and add the parent boundary.
do $$
declare item record; own_rule text;
begin
 for item in select * from (values
   ('projects','published'), ('events','published'), ('officers','active'),
   ('meetings','true'), ('expenses','status = ''Published'''),
   ('finance_documents','status = ''Published'''),
   ('official_records','status = ''Published'''), ('reports','status = ''Published''')
 ) as rules(table_name, predicate)
 loop
   execute format('drop policy if exists %I on public.%I', 'public_read_published_' || item.table_name, item.table_name);
   execute format('create policy %I on public.%I for select to anon, authenticated using (%s and exists (select 1 from public.academic_terms t where t.id = %I.term_id and t.publication_status = ''published''))', 'public_read_published_' || item.table_name, item.table_name, item.predicate, item.table_name);
 end loop;
end $$;
drop policy if exists public_read_published_site_settings on public.site_settings;
create policy public_read_published_site_settings on public.site_settings for select to anon, authenticated using (exists (select 1 from public.academic_terms t where t.council_id = site_settings.council_id and t.publication_status = 'published'));
-- Attendance and event_images policies join their parent, whose RLS now hides archives.

create or replace function public.admin_manage_term(p_operation text, p_id text, p_expected_updated_at timestamptz, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_term public.academic_terms%rowtype; saved public.academic_terms%rowtype;
 term_year text; term_semester text; term_start date; term_end date; term_label text;
 headers jsonb; reason text;
begin
 if p_operation not in ('create','update','publish','current','archive','restore') then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Unknown term action.');
 end if;
 -- Serialize all term changes, including creation and overlap checks.
 perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
 headers := coalesce(nullif(current_setting('request.headers',true), '')::jsonb, '{}'::jsonb);
 begin
   reason := btrim(coalesce(convert_from(decode(headers->>'x-admin-reason-b64','base64'),'UTF8'),''));
 exception when others then reason := ''; end;
 if p_operation <> 'create' then
   select * into current_term from public.academic_terms where id = p_id and council_id = 'fte-ssc' for update;
   if not found then return jsonb_build_object('ok',false,'code','not_found','message','Term was not found.'); end if;
   if p_expected_updated_at is null or current_term.updated_at is distinct from p_expected_updated_at then
     return jsonb_build_object('ok',false,'code','conflict','message','This term changed. Reload and review before saving.');
   end if;
 end if;
 if p_operation = 'current' and current_term.publication_status <> 'published' then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Publish this term first.');
 elsif p_operation = 'archive' and current_term.is_current then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Set another published term as current before archiving this term.');
 elsif p_operation = 'archive' and (char_length(reason) < 10 or char_length(reason) > 500) then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Give a reason of 10–500 characters.');
 elsif p_operation = 'archive' and current_term.publication_status = 'archived' then
   return jsonb_build_object('ok',false,'code','invalid_input','message','This term is already archived.');
 elsif p_operation = 'publish' and current_term.publication_status <> 'draft' then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Only a draft term can be published.');
 elsif p_operation = 'restore' and current_term.publication_status <> 'archived' then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Only an archived term can be restored.');
 elsif p_operation = 'update' and current_term.publication_status <> 'draft' then
   if not exists (select 1 from public.admin_settings where council_id = 'fte-ssc' and allow_corrections) then
     return jsonb_build_object('ok',false,'code','forbidden','message','Enable corrections before changing a published or archived term.');
   end if;
   if char_length(reason) < 10 or char_length(reason) > 500 then
     return jsonb_build_object('ok',false,'code','invalid_input','message','Give a correction reason of 10–500 characters.');
   end if;
 end if;
 if p_operation in ('create','update') then
   term_year := coalesce(p_payload->>'academic_year',current_term.academic_year);
   term_semester := coalesce(p_payload->>'name',current_term.name);
   term_start := coalesce((p_payload->>'starts_on')::date,current_term.starts_on);
   term_end := coalesce((p_payload->>'ends_on')::date,current_term.ends_on);
   term_label := btrim(coalesce(p_payload->>'label',current_term.label,term_semester));
   if term_year !~ '^\d{4}-\d{4}$' or split_part(term_year,'-',2)::int <> split_part(term_year,'-',1)::int + 1
     or term_semester not in ('First Semester','Second Semester','Midyear')
     or term_start is null or term_end is null or term_start > term_end
     or char_length(term_label) not between 1 and 120 then
     return jsonb_build_object('ok',false,'code','invalid_input','message','Check the term label, school year, semester and dates.');
   end if;
   if exists (select 1 from public.academic_terms where council_id = 'fte-ssc' and id <> p_id and
     ((academic_year = term_year and name = term_semester) or (starts_on <= term_end and term_start <= ends_on))) then
     return jsonb_build_object('ok',false,'code','conflict','message','This term already exists or its dates overlap another term.');
   end if;
   if p_operation = 'create' then
     insert into public.academic_terms(id,council_id,slug,academic_year,name,label,starts_on,ends_on,publication_status,is_current,opening_cents)
     values(p_id,'fte-ssc','ay-'||term_year||'-'||lower(replace(term_semester,' ','-')),term_year,term_semester,term_label,term_start,term_end,'draft',false,coalesce((p_payload->>'opening_cents')::bigint,0)) returning * into saved;
   else
     update public.academic_terms set academic_year = term_year, name = term_semester, label = term_label,
       slug = 'ay-'||term_year||'-'||lower(replace(term_semester,' ','-')), starts_on = term_start, ends_on = term_end,
       opening_cents = coalesce((p_payload->>'opening_cents')::bigint,opening_cents)
     where id = p_id returning * into saved;
   end if;
 elsif p_operation = 'current' then
   update public.academic_terms set is_current = false where council_id = 'fte-ssc' and is_current and id <> p_id;
   update public.academic_terms set is_current = true where id = p_id returning * into saved;
 else
   update public.academic_terms set publication_status = case when p_operation = 'archive' then 'archived' else 'published' end where id = p_id returning * into saved;
 end if;
 return jsonb_build_object('ok',true,'data',to_jsonb(saved));
end $$;
revoke all on function public.admin_manage_term(text,text,timestamptz,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_manage_term(text,text,timestamptz,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
