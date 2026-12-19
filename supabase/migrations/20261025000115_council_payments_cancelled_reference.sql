-- PM-05. A cancellation voids the claim; refunds retain the reference lock.
-- Additive migration, deliberately unapplied to hosted databases.
begin;
drop index public.council_payment_transaction_in_use;
create unique index council_payment_transaction_in_use on public.council_payment_submissions(
  method_key, upper(regexp_replace(normalize(transaction_reference, NFKC), '[^A-Za-z0-9]', '', 'g'))
) where payment_status not in ('rejected','cancelled');
commit;
