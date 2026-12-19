-- PM-06. Defence in depth for service-role RPC callers. Deliberately unapplied.
begin;
create function public.council_payment_update_invariants()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare field text;
begin
  foreach field in array array['id','payableId','reference','identity','totalCents','paidCents','lines','quantity','transactionReference','method'] loop
    if new.data->field is distinct from old.data->field then
      raise exception 'immutable payment fields';
    end if;
  end loop;
  if row(new.id,new.payable_id,new.reference,new.student_id,new.method_key,new.transaction_reference,new.quantity,new.total_cents)
    is distinct from row(old.id,old.payable_id,old.reference,old.student_id,old.method_key,old.transaction_reference,old.quantity,old.total_cents)
    then raise exception 'immutable payment fields'; end if;
  if new.payment_status is distinct from new.data->>'paymentStatus' then
    raise exception 'invalid payment transition'; end if;
  if new.payment_status <> old.payment_status and not (
    (old.payment_status='pending' and new.payment_status in ('verified','rejected','cancelled'))
    or (old.payment_status='verified' and new.payment_status in ('cancelled','refunded'))
  ) then raise exception 'invalid payment transition'; end if;
  if new.payment_status <> old.payment_status and old.data->>'fulfilmentStatus'='claimed'
    then raise exception 'claimed goods require reconciliation'; end if;
  return new;
end;
$$;
create trigger council_payment_update_invariants before update on public.council_payment_submissions
  for each row execute function public.council_payment_update_invariants();
revoke all on function public.council_payment_update_invariants() from public,anon,authenticated;
grant execute on function public.council_payment_update_invariants() to service_role;
commit;
