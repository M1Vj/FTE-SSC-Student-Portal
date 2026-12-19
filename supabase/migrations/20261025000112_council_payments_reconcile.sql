-- PM-02, PM-03, H-3, M-8. Deliberately unapplied.
-- Remittance history is append-only: a mistake is fixed by a correction (or a
-- zero-amount reversal) that references the original. Close-out needs no
-- remittance (a reason explains it), refuses pending proofs, and records the
-- verified, remitted and variance totals. Remittance facts stay recordable
-- after close-out; the roster and every other collection action stay locked.
begin;
create function public.council_payment_records_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare config jsonb; history text;
begin
  select p.config into config from public.council_payables p where p.id=new.payable_id for update;
  if tg_op='UPDATE' then
    foreach history in array array['remittances','remittanceCorrections','audit'] loop
      if jsonb_typeof(coalesce(new.data->history,'[]'::jsonb)) is distinct from 'array'
        or jsonb_typeof(coalesce(old.data->history,'[]'::jsonb)) is distinct from 'array'
        then raise exception 'collection history must be an array'; end if;
      -- JSONB equality per position: earlier entries are never edited, removed or reordered.
      if exists (
        select 1 from jsonb_array_elements(coalesce(old.data->history,'[]'::jsonb)) with ordinality as prior(event,position)
        where coalesce(new.data->history,'[]'::jsonb)->((prior.position-1)::integer) is distinct from prior.event
      ) then raise exception 'collection history is append-only'; end if;
    end loop;
  end if;
  if nullif(config->>'closedOutAt','') is not null
    and (tg_op<>'UPDATE' or new.data->'roster' is distinct from old.data->'roster')
    then raise exception 'collection closed'; end if;
  return new;
end;
$$;
drop trigger council_payment_records_closed on public.council_payment_collection_records;
create trigger council_payment_records_closed before insert or update on public.council_payment_collection_records for each row execute function public.council_payment_records_guard();

create or replace function public.council_payment_collection_change(p_id uuid,p_version integer,p_action text,p_value jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.council_payables%rowtype; records jsonb; at_time timestamptz := clock_timestamp(); field_name text;
  event jsonb; pending_count bigint; verified_cents bigint; remitted_cents bigint; reason text;
begin
  select * into p from public.council_payables where id=p_id for update;
  if p.id is null or nullif(trim(p_actor),'') is null
    or (nullif(p.config->>'closedOutAt','') is not null and p_action not in ('remittance','correct_remittance'))
    then raise exception 'stale or closed collection'; end if;
  select data into records from public.council_payment_collection_records where payable_id=p_id;
  records := coalesce(records,'{"version":1,"roster":[],"remittances":[],"audit":[]}'::jsonb);
  records := jsonb_set(records,'{remittanceCorrections}',coalesce(records->'remittanceCorrections','[]'::jsonb));
  if (records->>'version')::integer is distinct from p_version then raise exception 'stale collection records'; end if;
  event := jsonb_build_object('actor',p_actor,'at',at_time,'action',p_action,'reason','');
  if p_action='roster' then
    if jsonb_typeof(p_value) is distinct from 'array' or jsonb_array_length(p_value)>10000 then raise exception 'invalid roster'; end if;
    records := jsonb_set(records,'{roster}',p_value);
  elsif p_action='remittance' then
    if jsonb_typeof(p_value) is distinct from 'object'
      or jsonb_typeof(p_value->'amountCents') is distinct from 'number' then raise exception 'invalid remittance'; end if;
    if (p_value->>'amountCents')::numeric not between 1 and 100000000
      or (p_value->>'amountCents')::numeric <> trunc((p_value->>'amountCents')::numeric) then raise exception 'invalid remittance'; end if;
    foreach field_name in array array['from','to','notes','at'] loop
      if jsonb_typeof(p_value->field_name) is distinct from 'string'
        -- Notes are optional; the other fields must hold visible text.
        or (field_name<>'notes' and nullif(btrim(p_value->>field_name, ' ' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'') is null)
        -- Count supplementary characters as two UTF-16 units, like the HTTP validator.
        or length(regexp_replace(p_value->>field_name, U&'[\+010000-\+10FFFF]', 'xx', 'g')) > (case when field_name='notes' then 1000 else 160 end)
        or (p_value->>field_name) ~ '[[:cntrl:]]' or (p_value->>field_name) ~ U&'[\0080-\009F]'
        then raise exception 'invalid remittance'; end if;
    end loop;
    if (p_value->>'at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      or (p_value->>'at')::timestamptz > at_time then raise exception 'invalid remittance'; end if;
    records := jsonb_set(records,'{remittances}',(records->'remittances')||jsonb_build_array(p_value));
  elsif p_action='correct_remittance' then
    reason := btrim(coalesce(p_value->>'reason',''));
    if jsonb_typeof(p_value) is distinct from 'object'
      or jsonb_typeof(p_value->'id') is distinct from 'string' or nullif(p_value->>'id','') is null
      or exists(select 1 from jsonb_array_elements(records->'remittanceCorrections') c where c->>'id'=p_value->>'id')
      or jsonb_typeof(p_value->'correctsId') is distinct from 'string'
      or not exists(select 1 from jsonb_array_elements(records->'remittances') r where r->>'id'=p_value->>'correctsId')
      or jsonb_typeof(p_value->'amountCents') is distinct from 'number'
      or (p_value->>'amountCents')::numeric not between 0 and 100000000
      or (p_value->>'amountCents')::numeric <> trunc((p_value->>'amountCents')::numeric)
      or (p_value->>'kind') is distinct from (case when (p_value->>'amountCents')::numeric=0 then 'reversal' else 'correction' end)
      or jsonb_typeof(p_value->'notes') is distinct from 'string'
      or length(p_value->>'notes') > 1000 or (p_value->>'notes') ~ '[[:cntrl:]]' or (p_value->>'notes') ~ U&'[\0080-\009F]'
      or jsonb_typeof(p_value->'reason') is distinct from 'string'
      or length(reason) not between 10 and 500 or reason ~ '[[:cntrl:]]' or reason ~ U&'[\0080-\009F]'
      then raise exception 'invalid remittance correction'; end if;
    records := jsonb_set(records,'{remittanceCorrections}',(records->'remittanceCorrections')
      ||jsonb_build_array(p_value||jsonb_build_object('reason',reason,'actor',p_actor,'recordedAt',at_time)));
    event := event||jsonb_build_object('reason',reason,'correctsId',p_value->>'correctsId');
  elsif p_action='close' then
    reason := btrim(coalesce(p_value#>>'{}',''));
    if jsonb_typeof(p_value) is distinct from 'string' or length(reason) not between 10 and 1000
      or reason ~ '[[:cntrl:]]' then raise exception 'invalid close-out reason'; end if;
    select count(*) filter (where payment_status='pending'), coalesce(sum(total_cents) filter (where payment_status='verified'),0)
      into pending_count, verified_cents from public.council_payment_submissions where payable_id=p_id;
    if pending_count > 0 then raise exception 'pending submissions must be verified or rejected before close-out'; end if;
    select coalesce(sum(coalesce(
      (select (c.value->>'amountCents')::bigint from jsonb_array_elements(records->'remittanceCorrections') with ordinality as c(value,n)
        where c.value->>'correctsId'=r.value->>'id' order by c.n desc limit 1),
      (r.value->>'amountCents')::bigint)),0)
      into remitted_cents from jsonb_array_elements(records->'remittances') as r(value);
    event := event||jsonb_build_object('reason',reason,'verifiedCents',verified_cents,'remittedCents',remitted_cents,'varianceCents',verified_cents-remitted_cents);
  else raise exception 'invalid collection action'; end if;
  records := jsonb_set(records,'{audit}',(records->'audit')||jsonb_build_array(event));
  records := jsonb_set(records,'{version}',to_jsonb(p_version+1));
  -- Plain UPDATE when the row exists: an upsert fires the INSERT trigger, which a
  -- closed collection refuses, before resolving the conflict.
  update public.council_payment_collection_records set data=records where payable_id=p_id;
  if not found then insert into public.council_payment_collection_records(payable_id,data) values(p_id,records); end if;
  if p_action='close' then
    p.version := p.version+1;
    p.config := p.config || jsonb_build_object('version',p.version,'status','closed','closedOutAt',at_time,'closedOutBy',p_actor);
    update public.council_payables set config=p.config,version=p.version where id=p_id;
  end if;
  insert into public.council_payment_audit(payable_id,actor,action,detail) values(p_id,p_actor,'collection_'||p_action,
    jsonb_build_object('version',p.version,'recordsVersion',p_version+1)||(event-'actor'-'at'-'action'));
  return jsonb_build_object('payable',p.config,'records',records);
end;
$$;
revoke all on function public.council_payment_records_guard() from public,anon,authenticated;
commit;
