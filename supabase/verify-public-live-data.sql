-- Read-only operator verification after public_live_data + seed-demo.
begin read only;
select board_title, current_term, tagline, footer_quote,
 footer_statement_line1, footer_statement_line2, footer_statement_line3, footer_statement_line4
from public.site_settings where council_id='fte-ssc';
-- Expect zero on the untouched demo copy; admin-authored copy is preserved by the seed.
select count(*) as remaining_known_placeholders from public.site_settings
where council_id='fte-ssc' and (board_title='FTE-SSC Transparency Board — Local Seed'
 or current_term='First Semester · Local Seed' or tagline='Open books. Verified spending.'
 or footer_quote='Seed footer: transparency creates trust.' or announcement_title='Seed announcement'
 or announcement_body='Seeded while the local stack is up.');
select t.slug,t.publication_status,t.opening_cents,f.inflow_cents,f.committed_cents,
 t.opening_cents+f.inflow_cents-f.committed_cents-
 coalesce((select sum(e.amount_cents) from public.expenses e where e.term_id=t.id and e.status='Published'),0) as available_cents
from public.academic_terms t join public.term_funds f on f.term_id=t.id order by t.starts_on desc;
select id,portrait_path from public.officers where term_id='TERM-2026-2027-FIRST' order by id;
select role_name,
 has_table_privilege(role_name,'public.meetings','SELECT') as raw_meetings_readable,
 has_table_privilege(role_name,'public.meeting_attendance','SELECT') as raw_attendance_readable,
 has_table_privilege(role_name,'public.term_funds','INSERT,UPDATE,DELETE') as ledger_write_granted,
 has_column_privilege(role_name,'public.expenses','amount_cents','SELECT') as raw_expense_readable,
 has_column_privilege(role_name,'public.projects','details','SELECT') as raw_project_totals_readable,
 has_column_privilege(role_name,'public.academic_terms','opening_cents','SELECT')
   or has_column_privilege(role_name,'public.term_funds','inflow_cents','SELECT')
   or has_column_privilege(role_name,'public.term_funds','committed_cents','SELECT')
   or has_column_privilege(role_name,'public.term_funds','spent_override_cents','SELECT') as raw_funds_readable,
 pg_catalog.has_function_privilege(role_name,'public.public_project_details(text)','EXECUTE') as project_details_rpc_executable
from (values ('anon'),('authenticated')) roles(role_name);
select pg_catalog.has_function_privilege('anon','public.public_officer_attendance(text)','EXECUTE') as anon_text_rpc,
 pg_catalog.has_function_privilege('anon','public.public_officer_attendance(uuid)','EXECUTE') as anon_uuid_rpc,
 pg_catalog.has_function_privilege('service_role','public.public_project_details(text)','EXECUTE') as service_role_project_details_rpc;
set local role anon;
-- Expect two seeded published ledger rows and no archived row.
select term_id from public.term_funds order by term_id;
select * from public.public_officer_attendance(p_term_key=>'TERM-2026-2027-FIRST');
select count(*) as archived_aggregate_rows from public.public_officer_attendance(p_term_key=>'TERM-2025-2026-MIDYEAR');
select count(*) as archived_ledger_rows from public.term_funds where term_id='TERM-2025-2026-MIDYEAR';
rollback;
