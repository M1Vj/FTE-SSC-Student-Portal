-- Creation-roll fence. Inserts from reviewed admin forms must remain in the
-- immutable reviewed term, even when the current term changes mid-request.
begin;

create trigger projects_guard_current_term_create
before insert on public.projects for each row
execute function public.guard_current_term_create();

create trigger meetings_guard_current_term_create
before insert on public.meetings for each row
execute function public.guard_current_term_create();

create trigger officers_guard_current_term_create
before insert on public.officers for each row
execute function public.guard_current_term_create();

commit;
