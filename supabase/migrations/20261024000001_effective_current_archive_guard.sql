-- Protect the flag-first/date-fallback current term inside the existing lifecycle lock.
begin;
create or replace function public.admin_manage_term(p_operation text, p_id text, p_expected_updated_at timestamptz, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_term public.academic_terms%rowtype; saved public.academic_terms%rowtype;
 term_year text; term_semester text; term_start date; term_end date; term_label text;
 headers jsonb; reason text; decision_date date; effective_current_id text;
begin
 if p_operation not in ('create','update','publish','current','archive','restore') then
   return jsonb_build_object('ok',false,'code','invalid_input','message','Unknown term action.');
 end if;
 -- Serialize all term changes, including creation and overlap checks.
 perform pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0));
 -- Capture the Manila date after the lifecycle lock, including midnight waits.
 decision_date := (clock_timestamp() at time zone 'Asia/Manila')::date;
 select id into effective_current_id from public.academic_terms
 where council_id = 'fte-ssc' and publication_status = 'published'
   and (is_current or (starts_on <= decision_date and ends_on >= decision_date))
 order by is_current desc, starts_on desc, id desc limit 1;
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
 elsif p_operation = 'archive' and current_term.id = effective_current_id then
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
