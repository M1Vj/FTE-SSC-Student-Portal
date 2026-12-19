-- M-6. Deliberately unapplied. Officers filter submissions by receipt email
-- state after an SMTP outage, and each listed row carries that state as a
-- read-only projection (never stored back). Replaces the six-argument page RPC.
begin;
drop function public.council_payment_submission_page(uuid,text,text,text,integer,integer);
create function public.council_payment_submission_page(p_payable_id uuid, p_query text, p_status text, p_fulfilment text, p_offset integer, p_limit integer, p_email text default '')
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb; reference_query text := upper(regexp_replace(normalize(coalesce(p_query,''), NFKC), '[^A-Za-z0-9]', '', 'g'));
begin
  if p_limit not between 1 and 50 or p_offset < 0 or length(p_query)>160
    or p_status not in ('','pending','verified','rejected','cancelled','refunded')
    or p_fulfilment not in ('','not_released','ready','claimed')
    or coalesce(p_email,'') not in ('','failed','sent','not_requested') then raise exception 'invalid filters'; end if;
  with rows as not materialized (
    select s.data, s.created_at, s.id, s.payment_status, s.reference, s.student_id, s.transaction_reference,
      case when not (s.data->>'receiptEmailConsent'='true' and nullif(s.data->'identity'->>'email','') is not null) then 'not_requested'
        when d.data->>'status' in ('sending','sent','failed') then d.data->>'status' else 'none' end as receipt
    from public.council_payment_submissions s
    left join public.council_payment_email_deliveries d on d.submission_id=s.id
    where s.payable_id=p_payable_id
  ), matching as not materialized (
    select data || jsonb_build_object('receiptDelivery', receipt) as data, created_at, id from rows
    where (p_status='' or payment_status=p_status)
      and (p_fulfilment='' or data->>'fulfilmentStatus'=p_fulfilment)
      and (coalesce(p_email,'')='' or receipt=p_email)
      and (p_query='' or strpos(lower(concat_ws(' ', reference, data->'identity'->>'name', student_id, transaction_reference)),lower(p_query))>0
        or (reference_query<>'' and strpos(transaction_reference, reference_query)>0))
  ), page as (select * from matching order by created_at,id limit p_limit offset p_offset)
  select jsonb_build_object('submissions', coalesce((select jsonb_agg(data order by created_at,id) from page),'[]'::jsonb), 'total', (select count(*) from matching)) into result;
  return result;
end;
$$;
revoke all on function public.council_payment_submission_page(uuid,text,text,text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.council_payment_submission_page(uuid,text,text,text,integer,integer,text) to service_role;
commit;
