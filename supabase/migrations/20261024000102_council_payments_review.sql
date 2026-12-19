-- Review hardening. Deliberately unapplied by this lane.
begin;
revoke all on public.council_payables, public.council_payment_submissions, public.council_payment_audit from public, anon, authenticated, service_role;
grant select, insert, update on public.council_payables, public.council_payment_submissions to service_role;
grant select, insert on public.council_payment_audit to service_role;
create trigger council_payment_audit_append_only
  before update or delete on public.council_payment_audit
  for each row execute function public.reject_admin_audit_log_mutation();
create index council_payment_submission_order on public.council_payment_submissions(payable_id, created_at, id);
create index council_payment_export_order on public.council_payment_submissions(created_at, id);
create function public.council_payment_summaries(p_payable_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'payableId', payable_id, 'submittedCents', submitted, 'verifiedCents', verified,
    'pendingCount', pending, 'toClaimCount', to_claim, 'claimedCount', claimed)), '[]'::jsonb)
  from (
    select payable_id,
      coalesce(sum(total_cents) filter (where payment_status in ('pending','verified')),0) submitted,
      coalesce(sum(total_cents) filter (where payment_status='verified'),0) verified,
      count(*) filter (where payment_status='pending') pending,
      count(*) filter (where payment_status='verified' and data->>'goods'='true' and data->>'fulfilmentStatus'<>'claimed') to_claim,
      count(*) filter (where payment_status='verified' and data->>'goods'='true' and data->>'fulfilmentStatus'='claimed') claimed
    from public.council_payment_submissions
    where p_payable_id is null or payable_id=p_payable_id group by payable_id
  ) totals;
$$;
create function public.council_payment_submission_page(p_payable_id uuid, p_query text, p_status text, p_fulfilment text, p_offset integer, p_limit integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_limit not between 1 and 50 or p_offset < 0 or length(p_query)>160
    or p_status not in ('','pending','verified','rejected','cancelled','refunded')
    or p_fulfilment not in ('','not_released','ready','claimed') then raise exception 'invalid filters'; end if;
  with matching as not materialized (
    select data, created_at, id from public.council_payment_submissions
    where payable_id=p_payable_id and (p_status='' or payment_status=p_status)
      and (p_fulfilment='' or data->>'fulfilmentStatus'=p_fulfilment)
      and (p_query='' or strpos(lower(concat_ws(' ', reference, data->'identity'->>'name', student_id, transaction_reference)),lower(p_query))>0)
  ), page as (select * from matching order by created_at,id limit p_limit offset p_offset)
  select jsonb_build_object('submissions', coalesce((select jsonb_agg(data order by created_at,id) from page),'[]'::jsonb), 'total', (select count(*) from matching)) into result;
  return result;
end;
$$;
revoke all on function public.council_payment_summaries(uuid), public.council_payment_submission_page(uuid,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.council_payment_summaries(uuid), public.council_payment_submission_page(uuid,text,text,text,integer,integer) to service_role;
commit;
