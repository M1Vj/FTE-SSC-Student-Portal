-- Officer-controlled pending holds and shared public budgets. Deliberately unapplied.
begin;
create unique index council_payment_one_pending on public.council_payment_submissions(payable_id, upper(trim(student_id))) where payment_status='pending';
alter table public.council_payment_submissions drop constraint council_payment_transaction_key;
create unique index council_payment_transaction_in_use on public.council_payment_submissions(method_key,transaction_reference) where payment_status<>'rejected';
create or replace function public.council_payment_submit(p_data jsonb, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.council_payables%rowtype; config jsonb; line jsonb; variant jsonb;
  used_quantity bigint; used_stock bigint; stock_limit integer; requested_quantity integer;
begin
  select * into p from public.council_payables where id=(p_data->>'payableId')::uuid for update;
  config := p.config;
  if p.id is null or p.version <> (p_data->>'payableVersion')::integer then raise exception 'stale payable'; end if;
  if config->>'status' <> 'open'
    or (nullif(config->>'opensAt','') is not null and now() < (config->>'opensAt')::timestamptz)
    or (nullif(config->>'closesAt','') is not null and now() >= (config->>'closesAt')::timestamptz)
    then raise exception 'payable closed'; end if;
  requested_quantity := (p_data->>'quantity')::integer;
  if p_data->>'paymentStatus'='pending' and exists(select 1 from public.council_payment_submissions
    where payable_id=p.id and upper(trim(student_id))=upper(trim(p_data->'identity'->>'studentId')) and payment_status='pending') then
    raise exception using errcode='23505',message='duplicate key value violates unique constraint "council_payment_one_pending"';
  end if;
  select coalesce(sum(quantity),0) into used_quantity from public.council_payment_submissions
    where payable_id=p.id and upper(trim(student_id))=upper(trim(p_data->'identity'->>'studentId')) and payment_status in ('pending','verified');
  if requested_quantity > (config->>'maxQuantity')::integer or requested_quantity+used_quantity > (config->>'perPayerLimit')::integer then raise exception 'payer limit'; end if;
  if config->>'pricing' = 'variants' then
    for line in select value from jsonb_array_elements(p_data->'lines') loop
      select value into variant from jsonb_array_elements(config->'variants') where value->>'id'=line->>'variantId';
      if variant is null then raise exception 'unknown variant'; end if;
      stock_limit := (variant->>'stock')::integer;
      if stock_limit is not null then
        select coalesce(sum((l.value->>'quantity')::integer),0) into used_stock
          from public.council_payment_submissions s cross join lateral jsonb_array_elements(s.data->'lines') l
          where s.payable_id=p.id and s.payment_status in ('pending','verified') and l.value->>'variantId'=line->>'variantId';
        if used_stock+(line->>'quantity')::integer > stock_limit then raise exception 'insufficient stock'; end if;
      end if;
    end loop;
  end if;
  insert into public.council_payment_submissions(id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
    values ((p_data->>'id')::uuid,p.id,p_data->>'reference',p_data->'identity'->>'studentId',
      (p_data->'method'->>'kind')||':'||(p_data->'method'->>'accountNumber'),p_data->>'transactionReference',requested_quantity,
      (p_data->>'totalCents')::bigint,p_data->>'paymentStatus',1,p_data);
  insert into public.council_payment_audit(payable_id,submission_id,actor,action,detail)
    values (p.id,(p_data->>'id')::uuid,p_actor,'submitted',jsonb_build_object('paymentStatus',p_data->'paymentStatus','totalCents',p_data->'totalCents'));
  return p_data;
end;
$$;

create or replace function public.council_payment_update(p_data jsonb, p_expected_version integer, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_row public.council_payment_submissions%rowtype; p_config jsonb; line jsonb; variant jsonb; used_quantity bigint; used_stock bigint; stock_limit integer;
begin
  -- Same payable-first order as submissions, keeping reservation changes serialized.
  select config into p_config from public.council_payables where id=(p_data->>'payableId')::uuid for update;
  select * into current_row from public.council_payment_submissions where id=(p_data->>'id')::uuid for update;
  if current_row.id is null or current_row.version <> p_expected_version or (p_data->>'version')::integer <> p_expected_version+1 then raise exception 'stale submission'; end if;
  if current_row.payment_status='pending' and p_data->>'paymentStatus'='verified' then
    select coalesce(sum(quantity),0) into used_quantity from public.council_payment_submissions
      where payable_id=current_row.payable_id and id<>current_row.id and student_id=current_row.student_id
        and payment_status in ('pending','verified');
    if used_quantity+current_row.quantity > (p_config->>'perPayerLimit')::integer then raise exception 'payer limit'; end if;
    if p_config->>'pricing'='variants' then
      for line in select value from jsonb_array_elements(current_row.data->'lines') loop
        select value into variant from jsonb_array_elements(p_config->'variants') where value->>'id'=line->>'variantId';
        if variant is null then raise exception 'unknown variant'; end if;
        stock_limit := (variant->>'stock')::integer;
        if stock_limit is not null then
          select coalesce(sum((l.value->>'quantity')::integer),0) into used_stock
            from public.council_payment_submissions s cross join lateral jsonb_array_elements(s.data->'lines') l
            where s.payable_id=current_row.payable_id and s.id<>current_row.id
              and s.payment_status in ('pending','verified')
              and l.value->>'variantId'=line->>'variantId';
          if used_stock+(line->>'quantity')::integer > stock_limit then raise exception 'insufficient stock'; end if;
        end if;
      end loop;
    end if;
  end if;
  update public.council_payment_submissions set data=p_data,payment_status=p_data->>'paymentStatus',version=p_expected_version+1 where id=current_row.id;
  insert into public.council_payment_audit(payable_id,submission_id,actor,action,detail)
    values (current_row.payable_id,current_row.id,p_actor,'submission_updated',jsonb_build_object('before',current_row.data->'paymentStatus','after',p_data->'paymentStatus','fulfilment',p_data->'fulfilmentStatus','event',p_data->'audit'->-1));
  return p_data;
end;
$$;

create function public.council_payment_stale_holds(p_payable uuid,p_days integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if p_days < 1 or p_days > 3650 or p_days is null then raise exception 'invalid age'; end if;
  return coalesce((select jsonb_agg(data order by created_at,id) from (
    select data,created_at,id from public.council_payment_submissions
    where payable_id=p_payable and payment_status='pending' and created_at < now()-make_interval(days=>p_days)
    order by created_at,id limit 100
  ) rows),'[]'::jsonb);
end;
$$;
create function public.council_payment_release_stale(p_payable uuid,p_days integer,p_selected jsonb,p_reason text,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare pick jsonb; s public.council_payment_submissions%rowtype; updated jsonb; count_released integer := 0;
begin
  if p_days is null or p_days < 1 or p_days > 3650 or jsonb_typeof(p_selected)<>'array'
    or jsonb_array_length(p_selected) not between 1 and 100 or length(trim(p_reason)) not between 5 and 1000
    or p_reason is null or nullif(trim(p_actor),'') is null then raise exception 'invalid release'; end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(p_selected)) <> jsonb_array_length(p_selected) then raise exception 'duplicate selection'; end if;
  perform 1 from public.council_payables where id=p_payable for update;
  for pick in select value from jsonb_array_elements(p_selected) order by value->>'id' loop
    select * into s from public.council_payment_submissions where id=(pick->>'id')::uuid for update;
    if s.id is null or s.payable_id<>p_payable or s.payment_status<>'pending' or s.version<>(pick->>'version')::integer
      or s.created_at >= now()-make_interval(days=>p_days) then raise exception 'stale release selection'; end if;
    updated := s.data || jsonb_build_object('paymentStatus','rejected','fulfilmentStatus','not_released','version',s.version+1,
      'audit',coalesce(s.data->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object('action','rejected','actor',p_actor,'at',now(),'reason',p_reason)));
    perform public.council_payment_update(updated,s.version,p_actor);
    count_released := count_released+1;
  end loop;
  return jsonb_build_object('released',count_released);
end;
$$;
revoke all on function public.council_payment_stale_holds(uuid,integer),public.council_payment_release_stale(uuid,integer,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.council_payment_stale_holds(uuid,integer),public.council_payment_release_stale(uuid,integer,jsonb,text,text) to service_role;

create table public.council_payment_rate_buckets (
  namespace text not null,
  bucket text not null,
  window_start timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key(namespace,bucket,window_start)
);
alter table public.council_payment_rate_buckets enable row level security;
revoke all on public.council_payment_rate_buckets from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.council_payment_rate_buckets to service_role;
create index council_payment_rate_expiry on public.council_payment_rate_buckets(window_start);
create function public.council_payment_rate(p_namespace text,p_client text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare window_at timestamptz := date_trunc('minute',now()); used integer; client_limit integer;
begin
  if p_namespace not in ('submit','lookup') or p_client !~ '^[a-f0-9]{64}$' then raise exception 'invalid rate key'; end if;
  client_limit := case when p_namespace='lookup' then 20 else 8 end;
  perform pg_advisory_xact_lock(hashtextextended('council-payment-rate:'||p_namespace,0));
  delete from public.council_payment_rate_buckets where window_start < window_at-interval '2 minutes';
  insert into public.council_payment_rate_buckets values(p_namespace,p_client,window_at,1)
    on conflict(namespace,bucket,window_start) do update set attempts=least(council_payment_rate_buckets.attempts+1,client_limit+1)
    returning attempts into used;
  if used>client_limit then return false; end if;
  insert into public.council_payment_rate_buckets values(p_namespace,'global',window_at,1)
    on conflict(namespace,bucket,window_start) do update set attempts=least(council_payment_rate_buckets.attempts+1,121)
    returning attempts into used;
  return used<=120;
end;
$$;
revoke all on function public.council_payment_rate(text,text) from public,anon,authenticated;
grant execute on function public.council_payment_rate(text,text) to service_role;

-- A manually requested metadata inventory. Never deletes proofs or infers a
-- retention deadline from the council's free-text notice.
create table public.council_payment_proof_observations (
  path text primary key,
  object_id uuid not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
alter table public.council_payment_proof_observations enable row level security;
revoke all on public.council_payment_proof_observations from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.council_payment_proof_observations to service_role;
create index council_payment_proof_reference on public.council_payment_submissions((data->>'proofPath'));
create function public.council_payment_proof_inventory()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare count_objects integer; objects jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('council-payment-proof-inventory',0));
  select count(*) into count_objects from (select id from storage.objects where bucket_id='council-payment-proofs' limit 10001) bounded;
  if count_objects>10000 then return jsonb_build_object('complete',false,'scanned',10000,'unreferenced','[]'::jsonb); end if;
  -- Drop observations for newly referenced or replaced objects. A later orphan
  -- starts a new grace period; a previous observation cannot authorize disposal.
  delete from public.council_payment_proof_observations observed where
    not exists(select 1 from storage.objects o where o.bucket_id='council-payment-proofs' and o.name=observed.path and o.id=observed.object_id)
    or exists(select 1 from public.council_payment_submissions s where s.data->>'proofPath'=observed.path);
  insert into public.council_payment_proof_observations(path,object_id)
    select o.name,o.id from storage.objects o where o.bucket_id='council-payment-proofs'
      and not exists(select 1 from public.council_payment_submissions s where s.data->>'proofPath'=o.name)
    on conflict(path) do update set last_seen=now();
  select coalesce(jsonb_agg(row),'[]'::jsonb) into objects from (
    select observed.path,observed.object_id,observed.first_seen,observed.last_seen,o.created_at,
      (o.created_at < now()-interval '7 days' and observed.first_seen < now()-interval '1 day') as review_eligible
    from public.council_payment_proof_observations observed join storage.objects o on o.id=observed.object_id
    where o.bucket_id='council-payment-proofs' order by observed.first_seen,observed.path limit 100
  ) row;
  return jsonb_build_object('complete',true,'scanned',count_objects,'unreferencedCount',(select count(*) from public.council_payment_proof_observations),'unreferenced',objects);
end;
$$;
revoke all on function public.council_payment_proof_inventory() from public,anon,authenticated;
grant execute on function public.council_payment_proof_inventory() to service_role;

commit;
