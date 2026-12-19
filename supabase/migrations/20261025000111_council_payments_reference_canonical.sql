-- PM-04. Deliberately unapplied. One spelling per provider receipt: the
-- duplicate guard and officer search compare an allowlisted canonical form
-- (NFKC, ASCII letters and digits only, upper case), the exact expression of
-- canonicalTransactionReference in TypeScript. Hosted payments hold no
-- submission rows yet; NOT VALID keeps any existing row untouched anyway.
begin;
drop index public.council_payment_transaction_in_use;
create unique index council_payment_transaction_in_use on public.council_payment_submissions(
  method_key, upper(regexp_replace(normalize(transaction_reference, NFKC), '[^A-Za-z0-9]', '', 'g'))
) where payment_status<>'rejected';
alter table public.council_payment_submissions
  add constraint council_payment_transaction_reference_canonical
  check (upper(regexp_replace(normalize(transaction_reference, NFKC), '[^A-Za-z0-9]', '', 'g')) <> '') not valid;

create or replace function public.council_payment_submission_page(p_payable_id uuid, p_query text, p_status text, p_fulfilment text, p_offset integer, p_limit integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb; reference_query text := upper(regexp_replace(normalize(coalesce(p_query,''), NFKC), '[^A-Za-z0-9]', '', 'g'));
begin
  if p_limit not between 1 and 50 or p_offset < 0 or length(p_query)>160
    or p_status not in ('','pending','verified','rejected','cancelled','refunded')
    or p_fulfilment not in ('','not_released','ready','claimed') then raise exception 'invalid filters'; end if;
  with matching as not materialized (
    select data, created_at, id from public.council_payment_submissions
    where payable_id=p_payable_id and (p_status='' or payment_status=p_status)
      and (p_fulfilment='' or data->>'fulfilmentStatus'=p_fulfilment)
      and (p_query='' or strpos(lower(concat_ws(' ', reference, data->'identity'->>'name', student_id, transaction_reference)),lower(p_query))>0
        or (reference_query<>'' and strpos(transaction_reference, reference_query)>0))
  ), page as (select * from matching order by created_at,id limit p_limit offset p_offset)
  select jsonb_build_object('submissions', coalesce((select jsonb_agg(data order by created_at,id) from page),'[]'::jsonb), 'total', (select count(*) from matching)) into result;
  return result;
end;
$$;
revoke all on function public.council_payment_submission_page(uuid,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.council_payment_submission_page(uuid,text,text,text,integer,integer) to service_role;
commit;
