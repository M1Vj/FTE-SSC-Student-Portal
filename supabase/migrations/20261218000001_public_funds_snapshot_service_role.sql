-- Read the published ledger and its expense total in one PostgreSQL statement
-- for server-side masking. Restricted exclusively to service_role so Finance
-- Stage 3 (20261217123502) keeps raw financial amounts off the anon Data API.
begin;

create function public.public_funds_snapshot(p_term_key text)
returns table (
  term_id text,
  opening_cents bigint,
  inflow_cents bigint,
  committed_cents bigint,
  spent_override_cents bigint,
  spent_note text,
  published_spent_cents numeric
)
language sql stable security definer set search_path = ''
as $$
  select
    t.id,
    case when f.term_id is not null then t.opening_cents end,
    f.inflow_cents,
    f.committed_cents,
    f.spent_override_cents,
    f.spent_note,
    (
      select coalesce(pg_catalog.sum(e.amount_cents), 0)
      from public.expenses e
      where e.term_id = t.id
        and e.council_id = t.council_id
        and e.status = 'Published'
    )
  from public.academic_terms t
  left join public.term_funds f on f.term_id = t.id
  where t.id = p_term_key
    and t.council_id = 'fte-ssc'
    and t.publication_status = 'published';
$$;

revoke all on function public.public_funds_snapshot(text)
  from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;
grant execute on function public.public_funds_snapshot(text) to service_role;

notify pgrst, 'reload schema';
commit;
