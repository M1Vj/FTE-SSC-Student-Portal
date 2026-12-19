-- INACTIVE / UNAPPLIED. Applying this access migration requires explicit
-- action-time authorization after inspecting the live function and its callers.
-- Migration 20261016000201 left this pure settings validator executable by
-- PUBLIC. Dedicated clearance identities inherit that permission even with
-- NOINHERIT, so the strict runtime/operator ACL assertions correctly reject it.
-- Preserve existing application roles and any other explicit grants. Do not
-- weaken clearance assertions or revoke privileges across an entire schema.
begin;
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid = pg_catalog.to_regprocedure('public.valid_option_lists(jsonb)')
      and p.prorettype = 'boolean'::pg_catalog.regtype
      and not p.prosecdef
      and p.provolatile = 'i'
      and p.proconfig = array['search_path=""']
  ) then
    raise exception 'Settings validator differs from the reviewed migration; inspect before changing access.';
  end if;
end $$;
grant execute on function public.valid_option_lists(jsonb)
  to anon, authenticated, service_role;
revoke execute on function public.valid_option_lists(jsonb) from public;
commit;
