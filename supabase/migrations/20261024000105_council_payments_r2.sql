-- PAY UP1 R2. Deliberately unapplied. Empty ciphertext means password re-entry.
begin;
alter table public.council_payment_smtp_settings
  drop constraint council_payment_smtp_settings_data_check,
  add constraint council_payment_smtp_settings_data_check check (
    (data->>'passwordCiphertext' = '' or data->>'passwordCiphertext' like 'v1.%')
    and not (data ? 'password') and not (data->'config' ? 'password')
  );

-- Return one JSON value to avoid PostgREST's row cap. Ordinary report/CSV reads
-- need only six identity fields, status and order value, never proof/privacy,
-- contact details or audit history. Keep chronological first-identity precedence
-- and the shared TypeScript reducer for normalized deduplication/roster parity.
create function public.council_payment_report_rows(p_payable_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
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
