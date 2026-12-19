-- Run after migrations in a fresh disposable database only.
begin;
set local role service_role;
do $$
declare
  payable_id uuid := gen_random_uuid();
  result jsonb;
  before_records jsonb;
  rejected boolean;
  original jsonb;
  before_payable jsonb;
  before_audit jsonb;
begin
  perform public.council_payment_save_payable(jsonb_build_object(
    'id',payable_id,'slug','versions-'||payable_id,'version',1,'status','open',
    'pricing','fixed','maxQuantity',2,'perPayerLimit',2),0,'synthetic-officer');
  result := public.council_payment_collection_change(payable_id,1,'roster','[]','synthetic-officer');
  if result->'payable'->>'version' is distinct from '1' or result->'records'->>'version' is distinct from '2' then
    raise exception 'roster must only advance the records version';
  end if;
  before_records := result->'records';
  rejected := false;
  begin
    perform public.council_payment_collection_change(payable_id,1,'roster','[]','synthetic-officer');
  exception when raise_exception then
    if sqlerrm <> 'stale collection records' then raise; end if;
    rejected := true;
  end;
  if not rejected or (select r.data from public.council_payment_collection_records r where r.payable_id=(result->'payable'->>'id')::uuid) is distinct from before_records then
    raise exception 'stale records write must leave records unchanged';
  end if;
  result := public.council_payment_collection_change(payable_id,2,'remittance',
    '{"from":"Synthetic treasurer","to":"Synthetic council","amountCents":100,"notes":"Synthetic turnover","at":"2026-10-01T00:00:00Z"}','synthetic-officer');
  if result->'payable'->>'version' is distinct from '1' or result->'records'->>'version' is distinct from '3' then
    raise exception 'remittance must only advance the records version';
  end if;
  original := jsonb_build_object(
    'id',gen_random_uuid(),'payableId',payable_id,'payableVersion',1,'version',1,
    'reference','VERSION-'||gen_random_uuid(),'identity',jsonb_build_object('studentId','SYNTHETIC'),
    'method',jsonb_build_object('kind','cash','accountNumber','SYNTHETIC'),
    'transactionReference',gen_random_uuid(),'quantity',1,'totalCents',100,
    'paymentStatus','pending','fulfilmentStatus','not_released','goods',false,
    'lines','[]'::jsonb,'audit','[]'::jsonb);
  perform public.council_payment_submit(original,'payer');
  -- SVC2-SEC-01: pending proofs block close-out without changing any state.
  before_records := result->'records';
  select to_jsonb(p) into before_payable from public.council_payables p where p.id=payable_id;
  select jsonb_agg(to_jsonb(a) order by a.id) into before_audit from public.council_payment_audit a;
  rejected := false;
  begin
    perform public.council_payment_collection_change(payable_id,3,'close','"Synthetic collection complete"','synthetic-officer');
  exception when raise_exception then
    if sqlerrm <> 'pending submissions must be verified or rejected before close-out' then raise; end if;
    rejected := true;
  end;
  if not rejected
    or (select r.data from public.council_payment_collection_records r where r.payable_id=(original->>'payableId')::uuid) is distinct from before_records
    or (select to_jsonb(p) from public.council_payables p where p.id=payable_id) is distinct from before_payable
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.council_payment_audit a) is distinct from before_audit
    or (select s.data from public.council_payment_submissions s where s.id=(original->>'id')::uuid) is distinct from original
    then raise exception 'pending close must be rejected without changing state';
  end if;
  perform public.council_payment_update(original || jsonb_build_object(
    'version',2,'paymentStatus','verified','audit',jsonb_build_array(jsonb_build_object(
      'action','verified','actor','synthetic-officer','at','2026-10-02T00:00:00Z'))),1,'synthetic-officer');
  result := public.council_payment_collection_change(payable_id,3,'close','"Synthetic collection complete"','synthetic-officer');
  if result->'payable'->>'version' is distinct from '2' or result->'records'->>'version' is distinct from '4' then
    raise exception 'close must advance both versions';
  end if;
  rejected := false;
  begin
    perform public.council_payment_submit(original || jsonb_build_object('id',gen_random_uuid(),'reference','CLOSED-'||gen_random_uuid()),'payer');
  exception when raise_exception then
    if sqlerrm not like '%stale%' and sqlerrm not like '%closed%' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'close must reject the old payer version'; end if;
end;
$$;
rollback;
