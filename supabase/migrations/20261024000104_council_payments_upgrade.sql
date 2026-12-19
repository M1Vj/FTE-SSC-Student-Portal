-- PAY UP1. Additive; deliberately unapplied by the implementation lane.
begin;
create table public.council_payment_collection_records (
  payable_id uuid primary key references public.council_payables(id),
  data jsonb not null default '{"version":1,"roster":[],"remittances":[],"audit":[]}'::jsonb
);
create table public.council_payment_smtp_settings (
  id boolean primary key default true check (id),
  version integer not null check (version > 0),
  data jsonb not null check (data->>'passwordCiphertext' like 'v1.%' and not (data ? 'password') and not (data->'config' ? 'password'))
);
create table public.council_payment_settings_audit (
  id uuid primary key default gen_random_uuid(), actor text not null,
  version integer not null, created_at timestamptz not null default now()
);
create table public.council_payment_email_deliveries (
  submission_id uuid primary key references public.council_payment_submissions(id),
  data jsonb not null check (data->>'status' in ('sending','sent','failed'))
);
alter table public.council_payment_collection_records enable row level security;
alter table public.council_payment_smtp_settings enable row level security;
alter table public.council_payment_settings_audit enable row level security;
alter table public.council_payment_email_deliveries enable row level security;
revoke all on public.council_payment_collection_records, public.council_payment_smtp_settings, public.council_payment_settings_audit, public.council_payment_email_deliveries from public,anon,authenticated,service_role;
grant select,insert,update on public.council_payment_collection_records, public.council_payment_smtp_settings, public.council_payment_email_deliveries to service_role;
grant select,insert on public.council_payment_settings_audit to service_role;
create trigger council_payment_settings_audit_append_only before update or delete on public.council_payment_settings_audit for each row execute function public.reject_admin_audit_log_mutation();

-- The core submission/update RPCs already take the payable lock first. These
-- triggers make close-out enforcement apply to those RPCs and direct writes.
create function public.council_payment_closed_guard()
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
      if event->>'action' is distinct from 'correction' or length(trim(coalesce(event->>'reason',''))) not between 5 and 1000
        or nullif(trim(event->>'actor'),'') is null or jsonb_array_length(new.data->'audit') <= jsonb_array_length(old.data->'audit')
        then raise exception 'audited correction required'; end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger council_payment_payable_closed before update on public.council_payables for each row execute function public.council_payment_closed_guard();
create trigger council_payment_submission_closed before insert or update on public.council_payment_submissions for each row execute function public.council_payment_closed_guard();
create trigger council_payment_records_closed before insert or update on public.council_payment_collection_records for each row execute function public.council_payment_closed_guard();

create function public.council_payment_collection_change(p_id uuid,p_version integer,p_action text,p_value jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.council_payables%rowtype; records jsonb; at_time timestamptz := clock_timestamp(); field_name text;
begin
  select * into p from public.council_payables where id=p_id for update;
  if p.id is null or nullif(p.config->>'closedOutAt','') is not null or nullif(trim(p_actor),'') is null then raise exception 'stale or closed collection'; end if;
  select data into records from public.council_payment_collection_records where payable_id=p_id;
  records := coalesce(records,'{"version":1,"roster":[],"remittances":[],"audit":[]}'::jsonb);
  if (records->>'version')::integer is distinct from p_version then raise exception 'stale collection records'; end if;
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
        or nullif(btrim(p_value->>field_name, ' ' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'') is null
        -- Count supplementary characters as two UTF-16 units, like the HTTP validator.
        or length(regexp_replace(p_value->>field_name, U&'[\+010000-\+10FFFF]', 'xx', 'g')) > (case when field_name='notes' then 1000 else 160 end)
        or (p_value->>field_name) ~ '[[:cntrl:]]' or (p_value->>field_name) ~ U&'[\0080-\009F]'
        then raise exception 'invalid remittance'; end if;
    end loop;
    if (p_value->>'at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      or (p_value->>'at')::timestamptz > at_time then raise exception 'invalid remittance'; end if;
    records := jsonb_set(records,'{remittances}',(records->'remittances')||jsonb_build_array(p_value));
  elsif p_action='close' then
    if jsonb_typeof(p_value) is distinct from 'string' or length(trim(p_value#>>'{}')) not between 5 and 1000 or jsonb_array_length(records->'remittances')=0 then raise exception 'record a remittance and close-out reason'; end if;
  else raise exception 'invalid collection action'; end if;
  records := jsonb_set(records,'{audit}',(records->'audit')||jsonb_build_array(jsonb_build_object('actor',p_actor,'at',at_time,'action',p_action,'reason',case when p_action='close' then p_value#>>'{}' else '' end)));
  records := jsonb_set(records,'{version}',to_jsonb(p_version+1));
  insert into public.council_payment_collection_records(payable_id,data) values(p_id,records) on conflict(payable_id) do update set data=excluded.data;
  if p_action='close' then
    p.version := p.version+1;
    p.config := p.config || jsonb_build_object('version',p.version,'status','closed','closedOutAt',at_time);
    update public.council_payables set config=p.config,version=p.version where id=p_id;
  end if;
  insert into public.council_payment_audit(payable_id,actor,action,detail) values(p_id,p_actor,'collection_'||p_action,jsonb_build_object('version',p.version,'recordsVersion',p_version+1,'reason',case when p_action='close' then p_value else 'null'::jsonb end));
  return jsonb_build_object('payable',p.config,'records',records);
end;
$$;
create function public.council_payment_smtp_save(p_data jsonb,p_version integer,p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare old_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('council-payment-smtp',0));
  select version into old_version from public.council_payment_smtp_settings where id=true;
  if coalesce(old_version,0) is distinct from p_version or (p_data->>'version')::integer is distinct from p_version+1 or nullif(trim(p_actor),'') is null then raise exception 'stale smtp settings'; end if;
  insert into public.council_payment_smtp_settings(id,version,data) values(true,p_version+1,p_data) on conflict(id) do update set version=excluded.version,data=excluded.data;
  insert into public.council_payment_settings_audit(actor,version) values(p_actor,p_version+1);
  return p_data;
end;
$$;
create function public.council_payment_email_claim(p_id uuid,p_data jsonb,p_retry boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare old_data jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('council-payment-email:'||p_id::text,0));
  if not exists(select 1 from public.council_payment_submissions where id=p_id and payment_status='verified' and data->>'receiptEmailConsent'='true' and nullif(data->'identity'->>'email','') is not null) then raise exception 'receipt email not eligible'; end if;
  select data into old_data from public.council_payment_email_deliveries where submission_id=p_id;
  if old_data is not null and (not p_retry or (old_data->>'status'='sending' and (old_data->>'at')::timestamptz > now()-interval '1 minute')) then return null; end if;
  insert into public.council_payment_email_deliveries(submission_id,data) values(p_id,p_data) on conflict(submission_id) do update set data=excluded.data;
  return p_data;
end;
$$;
create function public.council_payment_email_finish(p_id uuid,p_data jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.council_payment_email_deliveries set data=p_data where submission_id=p_id and data->>'attempt'=p_data->>'attempt';
$$;
revoke all on function public.council_payment_closed_guard(), public.council_payment_collection_change(uuid,integer,text,jsonb,text), public.council_payment_smtp_save(jsonb,integer,text), public.council_payment_email_claim(uuid,jsonb,boolean), public.council_payment_email_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.council_payment_collection_change(uuid,integer,text,jsonb,text), public.council_payment_smtp_save(jsonb,integer,text), public.council_payment_email_claim(uuid,jsonb,boolean), public.council_payment_email_finish(uuid,jsonb) to service_role;
commit;
