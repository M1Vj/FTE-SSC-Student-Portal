create or replace function public.admin_reorder_officers(
  p_term_id text,
  p_expected_ids text[],
  p_ordered_ids text[]
)
returns setof public.officers
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_ids text[];
begin
  select coalesce(array_agg(locked.id order by locked.sort_order, locked.name, locked.id), '{}')
    into current_ids
    from (
      select o.id, o.sort_order, o.name
      from public.officers o
      where o.term_id = p_term_id
      order by o.id
      for update
    ) locked;

  if current_ids is distinct from p_expected_ids then
    raise exception 'Officer order has changed' using errcode = 'PT409';
  end if;

  if p_ordered_ids is null
     or array_ndims(p_ordered_ids) is distinct from 1
     or cardinality(p_ordered_ids) <> cardinality(current_ids)
     or (select count(distinct id) from unnest(p_ordered_ids) as given(id))
        <> cardinality(current_ids)
     or not (p_ordered_ids <@ current_ids) then
    raise exception 'Officer order must include each officer exactly once' using errcode = 'PT400';
  end if;

  update public.officers o
  set sort_order = ranked.ordinality::integer
  from unnest(p_ordered_ids) with ordinality as ranked(id, ordinality)
  where o.term_id = p_term_id
    and o.id = ranked.id
    and o.sort_order is distinct from ranked.ordinality::integer;

  return query
    select o.* from public.officers o
    where o.term_id = p_term_id and o.id = any(current_ids)
    order by o.sort_order, o.name, o.id;
end;
$$;

revoke all on function public.admin_reorder_officers(text, text[], text[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_reorder_officers(text, text[], text[])
  to service_role;
