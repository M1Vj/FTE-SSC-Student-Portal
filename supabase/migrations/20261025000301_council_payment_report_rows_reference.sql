-- Section report: return each row's id and PAY reference so the section
-- dialog can show the PAY code and open the existing review. Still no proof,
-- privacy, contact, transaction reference or audit fields. Same signature,
-- grants and ordering as 20261024000105.
begin;
create or replace function public.council_payment_report_rows(p_payable_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'reference', s.reference,
    'identity', jsonb_build_object(
      'studentId', coalesce(s.data->'identity'->>'studentId',''),
      'name', coalesce(s.data->'identity'->>'name',''),
      'college', coalesce(s.data->'identity'->>'college',''),
      'program', coalesce(s.data->'identity'->>'program',''),
      'year', coalesce(s.data->'identity'->>'year',''),
      'section', coalesce(s.data->'identity'->>'section','')
    ),
    'paymentStatus', s.payment_status,
    'totalCents', s.total_cents
  ) order by s.created_at, s.id), '[]'::jsonb)
  from public.council_payment_submissions s where s.payable_id = p_payable_id;
$$;
revoke all on function public.council_payment_report_rows(uuid) from public,anon,authenticated;
grant execute on function public.council_payment_report_rows(uuid) to service_role;
commit;
