-- Run against a disposable database with the full migration chain applied.
-- Every fixture is rolled back. No hosted/operational database is permitted.
begin;
set local role service_role;
do $$
declare
  pid uuid := gen_random_uuid();
  config jsonb;
  previous_config jsonb;
  original jsonb;
  updated jsonb;
  candidate jsonb;
  field text;
  replacement jsonb;
  entry jsonb;
  refused boolean;
begin
  config := jsonb_build_object('id',pid,'slug','money-'||pid,'version',1,'status','open',
    'pricing','fixed','priceCents',100,'maxQuantity',10,'perPayerLimit',10);
  perform public.council_payment_save_payable(config,0,'synthetic-money');
  original := jsonb_build_object('id',gen_random_uuid(),'payableId',pid,'payableVersion',1,
    'version',1,'reference','PAY-'||gen_random_uuid(),'identity',jsonb_build_object('studentId','S1'),
    'method',jsonb_build_object('kind','cash','accountNumber',''),'transactionReference','ABC123',
    'quantity',1,'totalCents',100,'paymentStatus','verified','audit','[]'::jsonb,
    'lines',jsonb_build_array(jsonb_build_object('variantId','base','quantity',1,'unitCents',100,'totalCents',100)));
  perform public.council_payment_submit(original,'synthetic-money');
  updated := original || jsonb_build_object('version',2,'paymentStatus','cancelled');
  perform public.council_payment_update(updated,1,'synthetic-money');
  candidate := original || jsonb_build_object('id',gen_random_uuid(),'reference','PAY-'||gen_random_uuid(),
    'identity',jsonb_build_object('studentId','S2'),'transactionReference','abc.123');
  -- Scenario PM-05: cancelling releases the canonical OR/reference lock.
  perform public.council_payment_submit(candidate,'synthetic-money');
  original := candidate;
  -- Scenario PM-06: a verified payment cannot become pending again.
  refused := false;
  begin
    perform public.council_payment_update(original || jsonb_build_object('version',2,'paymentStatus','pending'),1,'synthetic-money');
  exception when others then
    if sqlerrm not like '%invalid payment transition%' then raise; end if;
    refused := true;
  end;
  if not refused then raise exception 'PM-06 accepted verified -> pending'; end if;
  -- Scenario PM-06: money and receipt identity remain immutable for RPC callers.
  foreach field in array array['totalCents','quantity','lines','transactionReference','method'] loop
    replacement := case field when 'totalCents' then '999'::jsonb when 'quantity' then '2'::jsonb
      when 'lines' then '[]'::jsonb when 'transactionReference' then '"OTHER"'::jsonb
      else '{"kind":"gcash","accountNumber":"OTHER"}'::jsonb end;
    refused := false;
    begin
      perform public.council_payment_update(original || jsonb_build_object('version',2,field,replacement),1,'synthetic-money');
    exception when others then
      if sqlerrm not like '%immutable payment fields%' then raise; end if;
      refused := true;
    end;
    if not refused then raise exception 'PM-06 accepted changed %',field; end if;
  end loop;
  -- Scenario PM-05: refunded claims retain their canonical reference lock.
  perform public.council_payment_update(original || jsonb_build_object('version',2,'paymentStatus','refunded'),1,'synthetic-money');
  refused := false;
  begin
    perform public.council_payment_submit(original || jsonb_build_object('id',gen_random_uuid(),
      'reference','PAY-'||gen_random_uuid(),'identity',jsonb_build_object('studentId','S3')),'synthetic-money');
  exception when unique_violation then
    if sqlerrm not like '%council_payment_transaction_in_use%' then raise; end if;
    refused := true;
  end;
  if not refused then raise exception 'PM-05 released refunded reference'; end if;
  -- Scenario PM-07: editing money terms preserves both complete configurations.
  previous_config := config;
  config := config || '{"version":2,"priceCents":200}'::jsonb;
  perform public.council_payment_save_payable(config,1,'synthetic-money');
  select detail into entry from public.council_payment_audit
    where payable_id=pid and action='payable_saved' and detail->>'version'='2';
  if entry->'before' is distinct from previous_config or entry->'after' is distinct from config
    then raise exception 'PM-07 missing before/after terms'; end if;
end;
$$;
rollback;
