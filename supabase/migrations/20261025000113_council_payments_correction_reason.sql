-- H-4. Deliberately unapplied. A closed-out collection's submission
-- corrections need a reason of at least 10 characters, matching the admin UI
-- and the TypeScript store. Only the reason floor changes.
begin;
create or replace function public.council_payment_closed_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare config jsonb; event jsonb;
begin
  if tg_table_name='council_payables' then
    if nullif(old.config->>'closedOutAt','') is not null then raise exception 'collection closed: audited submission corrections only'; end if;
  else
    select p.config into config from public.council_payables p where p.id=new.payable_id for update;
    if nullif(config->>'closedOutAt','') is not null then
      if tg_table_name<>'council_payment_submissions' or tg_op<>'UPDATE' then raise exception 'collection closed'; end if;
      -- JSONB equality preserves each historical event, including its position.
      -- Check types separately so missing/JSON-null/non-array histories fail closed.
      if jsonb_typeof(old.data->'audit') is distinct from 'array'
        or jsonb_typeof(new.data->'audit') is distinct from 'array'
        then raise exception 'audited correction requires array history'; end if;
      if exists (
        select 1 from jsonb_array_elements(old.data->'audit') with ordinality as prior(event,position)
        where new.data->'audit'->((prior.position-1)::integer) is distinct from prior.event
      ) then raise exception 'audited correction must preserve historical audit prefix'; end if;
      event := new.data->'audit'->-1;
      if event->>'action' is distinct from 'correction' or length(trim(coalesce(event->>'reason',''))) not between 10 and 1000
        or nullif(trim(event->>'actor'),'') is null or jsonb_array_length(new.data->'audit') <= jsonb_array_length(old.data->'audit')
        then raise exception 'audited correction required'; end if;
    end if;
  end if;
  return new;
end;
$$;

commit;
