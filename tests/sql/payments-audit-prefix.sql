-- Run only in a fresh disposable database after the repository migrations.
-- Each attack must leave the submission, version and append-only audit unchanged.
begin;
set local role service_role;
do $$
declare
  payable_id uuid := gen_random_uuid();
  submission_id uuid := gen_random_uuid();
  original jsonb;
  candidate jsonb;
  valid_candidate jsonb;
  attack text;
  action text;
  prefix jsonb;
  shape jsonb;
  legacy jsonb;
  legacy_rows jsonb[] := array[]::jsonb[];
  legacy_id uuid;
  previous_row jsonb;
  saved jsonb;
  audit_before jsonb;
  audit_after jsonb;
  rejected boolean;
begin
  perform public.council_payment_save_payable(jsonb_build_object(
    'id',payable_id,'slug','prefix-'||payable_id,'version',1,'status','open',
    'pricing','fixed','maxQuantity',2,'perPayerLimit',2),0,'synthetic-officer');
  original := jsonb_build_object(
    'id',submission_id,'payableId',payable_id,'payableVersion',1,'version',1,
    'reference','PREFIX-'||submission_id,'identity',jsonb_build_object('studentId','SYNTHETIC'),
    'method',jsonb_build_object('kind','cash','accountNumber','SYNTHETIC'),
    'transactionReference',submission_id,'quantity',1,'totalCents',100,
    'paymentStatus','pending','fulfilmentStatus','not_released','goods',true,
    'lines','[]'::jsonb,'audit',jsonb_build_array(jsonb_build_object(
      'action','submitted','actor','payer','at','2026-10-01T00:00:00Z')));
  perform public.council_payment_submit(original,'payer');
  original := original || jsonb_build_object('version',2,'paymentStatus','verified',
    'audit',(original->'audit')||jsonb_build_array(jsonb_build_object(
      'action','verified','actor','synthetic-verifier','at','2026-10-02T00:00:00Z')));
  perform public.council_payment_update(original,1,'synthetic-verifier');
  -- Existing malformed history must never turn a null SQL comparison into permission.
  for shape in select value from jsonb_array_elements('[null,{},"history",1,true,"missing"]'::jsonb) loop
    legacy_id := gen_random_uuid();
    legacy := original || jsonb_build_object('id',legacy_id,'version',1,
      'reference','PREFIX-'||legacy_id,'transactionReference',legacy_id,
      'identity',jsonb_build_object('studentId',legacy_id),'audit',shape);
    if shape='"missing"'::jsonb then legacy := legacy-'audit'; end if;
    perform public.council_payment_submit(legacy,'synthetic-officer');
    legacy_rows := array_append(legacy_rows,legacy);
  end loop;
  perform public.council_payment_collection_change(payable_id,1,'remittance',
    '{"from":"Synthetic treasurer","to":"Synthetic council","amountCents":100,"notes":"Synthetic remittance","at":"2026-10-01T00:00:00Z"}', 'synthetic-officer');
  perform public.council_payment_collection_change(payable_id,2,'close',
    '"Synthetic collection complete"','synthetic-officer');
  candidate := original || jsonb_build_object('version',3,'fulfilmentStatus','ready',
    'audit',(original->'audit')||jsonb_build_array(
      jsonb_build_object('action','ready','actor','synthetic-officer','at','2026-10-03T00:00:00Z'),
      jsonb_build_object('action','correction','actor','synthetic-officer','at','2026-10-03T00:00:00Z','reason','Late fulfilment correction')));
  valid_candidate := candidate;
  select to_jsonb(s) into previous_row from public.council_payment_submissions s where id=submission_id;
  select jsonb_agg(to_jsonb(a) order by a.id) into audit_before from public.council_payment_audit a;
  foreach attack in array array['timestamp','actor','replacement','reorder','truncate','padding',
    'null','missing','object','string','number','boolean','unchanged','missing-correction','blank-reason','stale-version'] loop
    candidate := valid_candidate;
    if attack='timestamp' then candidate := jsonb_set(candidate,'{audit,1,at}','"2026-10-04T00:00:00Z"');
    elsif attack='actor' then candidate := jsonb_set(candidate,'{audit,1,actor}','"replacement"');
    elsif attack='replacement' then candidate := jsonb_set(candidate,'{audit,1}','{}');
    elsif attack='reorder' then candidate := jsonb_set(candidate,'{audit}',jsonb_build_array(original->'audit'->1,original->'audit'->0)||jsonb_build_array(valid_candidate->'audit'->2,valid_candidate->'audit'->3));
    elsif attack='truncate' then candidate := jsonb_set(candidate,'{audit}',jsonb_build_array(original->'audit'->0,valid_candidate->'audit'->2,valid_candidate->'audit'->3));
    elsif attack='padding' then candidate := jsonb_set(candidate,'{audit}',jsonb_build_array(original->'audit'->1,original->'audit'->0,original->'audit'->1,valid_candidate->'audit'->2,valid_candidate->'audit'->3));
    elsif attack='null' then candidate := jsonb_set(candidate,'{audit}','null');
    elsif attack='missing' then candidate := candidate-'audit';
    elsif attack='object' then candidate := jsonb_set(candidate,'{audit}','{}');
    elsif attack='string' then candidate := jsonb_set(candidate,'{audit}','"history"');
    elsif attack='number' then candidate := jsonb_set(candidate,'{audit}','1');
    elsif attack='boolean' then candidate := jsonb_set(candidate,'{audit}','true');
    elsif attack='unchanged' then candidate := jsonb_set(candidate,'{audit}',original->'audit');
    elsif attack='missing-correction' then candidate := jsonb_set(candidate,'{audit}',(valid_candidate->'audit')-3);
    elsif attack='blank-reason' then candidate := jsonb_set(candidate,'{audit,3,reason}','"     "');
    end if;
    rejected := false;
    begin
      perform public.council_payment_update(candidate,case when attack='stale-version' then 1 else 2 end,'synthetic-officer');
    exception when raise_exception then
      if sqlerrm not like '%audited correction%' and not (attack='stale-version' and sqlerrm='stale submission') then raise; end if;
      rejected := true;
    end;
    if not rejected then raise exception 'REGRESSION: % accepted',attack; end if;
    select to_jsonb(s) into saved from public.council_payment_submissions s where id=submission_id;
    select jsonb_agg(to_jsonb(a) order by a.id) into audit_after from public.council_payment_audit a;
    if saved is distinct from previous_row or audit_after is distinct from audit_before
      then raise exception 'REGRESSION: rejected % mutated state',attack; end if;
  end loop;
  foreach legacy in array legacy_rows loop
    candidate := legacy || jsonb_build_object('version',2,'audit',valid_candidate->'audit');
    select to_jsonb(s) into previous_row from public.council_payment_submissions s where id=(legacy->>'id')::uuid;
    rejected := false;
    begin
      perform public.council_payment_update(candidate,1,'synthetic-officer');
    exception when raise_exception then
      if sqlerrm not like '%audited correction requires array history%' then raise; end if;
      rejected := true;
    end;
    if not rejected then raise exception 'REGRESSION: malformed old history accepted'; end if;
    select to_jsonb(s) into saved from public.council_payment_submissions s where id=(legacy->>'id')::uuid;
    select jsonb_agg(to_jsonb(a) order by a.id) into audit_after from public.council_payment_audit a;
    if saved is distinct from previous_row or audit_after is distinct from audit_before
      then raise exception 'REGRESSION: malformed old history refusal mutated state'; end if;
  end loop;
  -- SVC2-SEC-01: the transition guard must reject verified -> rejected even
  -- with a valid correction audit, without changing the row or global audit.
  candidate := jsonb_set(valid_candidate,'{paymentStatus}','"rejected"');
  candidate := jsonb_set(candidate,'{audit,2,action}','"rejected"');
  select to_jsonb(s) into previous_row from public.council_payment_submissions s where id=submission_id;
  select jsonb_agg(to_jsonb(a) order by a.id) into audit_before from public.council_payment_audit a;
  rejected := false;
  begin
    perform public.council_payment_update(candidate,2,'synthetic-officer');
  exception when raise_exception then
    if sqlerrm <> 'invalid payment transition' then raise; end if;
    rejected := true;
  end;
  select to_jsonb(s) into saved from public.council_payment_submissions s where id=submission_id;
  select jsonb_agg(to_jsonb(a) order by a.id) into audit_after from public.council_payment_audit a;
  if not rejected or saved is distinct from previous_row or audit_after is distinct from audit_before
    then raise exception 'REGRESSION: forbidden transition accepted or mutated state'; end if;
  -- Valid transitions still preserve the exact historical prefix.
  foreach action in array array['verified','cancelled','refunded','ready','claimed'] loop
    begin
      prefix := original->'audit';
      candidate := valid_candidate || jsonb_build_object(
        'paymentStatus',case when action in ('verified','rejected','cancelled','refunded') then action else 'verified' end,
        'fulfilmentStatus',case when action in ('ready','claimed') then action else 'not_released' end);
      candidate := jsonb_set(candidate,'{audit,2,action}',to_jsonb(action));
      saved := public.council_payment_update(candidate,2,'synthetic-officer');
      if saved->'audit' is distinct from candidate->'audit'
        or saved->'audit'->0 is distinct from prefix->0
        or saved->'audit'->1 is distinct from prefix->1
        then raise exception 'REGRESSION: valid % changed history',action; end if;
      raise exception using errcode='PZ001',message='rollback control';
    exception when sqlstate 'PZ001' then null;
    end;
  end loop;
end;
$$;
rollback;
