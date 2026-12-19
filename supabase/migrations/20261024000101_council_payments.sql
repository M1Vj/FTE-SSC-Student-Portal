-- Additive and deliberately unapplied by the implementation lane.
begin;
create table public.council_payables (
  id uuid primary key,
  slug text not null unique,
  version integer not null check (version > 0),
  config jsonb not null,
  created_at timestamptz not null default now()
);
create table public.council_payment_submissions (
  id uuid primary key,
  payable_id uuid not null references public.council_payables(id),
  reference text not null unique,
  student_id text not null,
  method_key text not null,
  transaction_reference text not null,
  quantity integer not null check (quantity > 0),
  total_cents bigint not null check (total_cents > 0),
  payment_status text not null check (payment_status in ('pending','verified','rejected','cancelled','refunded')),
  version integer not null check (version > 0),
  data jsonb not null,
  created_at timestamptz not null default now(),
  constraint council_payment_transaction_key unique (method_key, transaction_reference)
);
create index council_payment_payer on public.council_payment_submissions(payable_id, student_id);
create table public.council_payment_audit (
  id uuid primary key default gen_random_uuid(),
  payable_id uuid not null references public.council_payables(id),
  submission_id uuid references public.council_payment_submissions(id),
  actor text not null,
  action text not null,
  detail jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.council_payables enable row level security;
alter table public.council_payment_submissions enable row level security;
alter table public.council_payment_audit enable row level security;
revoke all on public.council_payables, public.council_payment_submissions, public.council_payment_audit from public, anon, authenticated;
grant select, insert, update on public.council_payables, public.council_payment_submissions to service_role;
grant select, insert on public.council_payment_audit to service_role;

create function public.council_payment_save_payable(p_config jsonb, p_expected_version integer, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_version integer;
begin
  if p_expected_version = 0 then
    if (p_config->>'version')::integer <> 1 then raise exception 'invalid version'; end if;
    insert into public.council_payables(id,slug,version,config)
      values ((p_config->>'id')::uuid,p_config->>'slug',1,p_config);
  else
    select version into current_version from public.council_payables where id=(p_config->>'id')::uuid for update;
    if current_version is null or current_version <> p_expected_version or (p_config->>'version')::integer <> p_expected_version+1 then raise exception 'stale payable'; end if;
    update public.council_payables set slug=p_config->>'slug',version=p_expected_version+1,config=p_config where id=(p_config->>'id')::uuid;
  end if;
  insert into public.council_payment_audit(payable_id,actor,action,detail)
    values ((p_config->>'id')::uuid,p_actor,'payable_saved',jsonb_build_object('version',p_config->'version'));
  return p_config;
end;
$$;

create function public.council_payment_submit(p_data jsonb, p_actor text)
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
  select coalesce(sum(quantity),0) into used_quantity from public.council_payment_submissions
    where payable_id=p.id and student_id=p_data->'identity'->>'studentId' and payment_status in ('pending','verified');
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

create function public.council_payment_update(p_data jsonb, p_expected_version integer, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_row public.council_payment_submissions%rowtype;
begin
  -- Same payable-first order as submissions, keeping reservation changes serialized.
  perform 1 from public.council_payables where id=(p_data->>'payableId')::uuid for update;
  select * into current_row from public.council_payment_submissions where id=(p_data->>'id')::uuid for update;
  if current_row.id is null or current_row.version <> p_expected_version or (p_data->>'version')::integer <> p_expected_version+1 then raise exception 'stale submission'; end if;
  update public.council_payment_submissions set data=p_data,payment_status=p_data->>'paymentStatus',version=p_expected_version+1 where id=current_row.id;
  insert into public.council_payment_audit(payable_id,submission_id,actor,action,detail)
    values (current_row.payable_id,current_row.id,p_actor,'submission_updated',jsonb_build_object('before',current_row.data->'paymentStatus','after',p_data->'paymentStatus','fulfilment',p_data->'fulfilmentStatus','event',p_data->'audit'->-1));
  return p_data;
end;
$$;
revoke all on function public.council_payment_save_payable(jsonb,integer,text),public.council_payment_submit(jsonb,text),public.council_payment_update(jsonb,integer,text) from public,anon,authenticated;
grant execute on function public.council_payment_save_payable(jsonb,integer,text),public.council_payment_submit(jsonb,text),public.council_payment_update(jsonb,integer,text) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values ('council-payment-proofs','council-payment-proofs',false,5242880,array['image/png','image/jpeg','application/pdf'])
  on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/png','image/jpeg','application/pdf'];
-- No public storage policies: access only through authenticated server endpoints.
commit;
