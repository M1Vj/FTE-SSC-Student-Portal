begin;

create table public.admin_deletion_approvals (
  id uuid primary key default gen_random_uuid(),
  target jsonb not null,
  term_id text,
  reason text not null check (char_length(btrim(reason)) between 10 and 500 and reason !~ '[[:cntrl:]]'),
  owner_id text not null check (owner_id like 'officer:_%'),
  requested_by text not null check (nullif(btrim(requested_by), '') is not null),
  requested_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'approved', 'declined', 'failed', 'reconciled')),
  reviewer_id text,
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text check (char_length(btrim(review_note)) between 1 and 500 and review_note !~ '[[:cntrl:]]'),
  reconciliation_disposition text check (reconciliation_disposition in ('unresolved', 'observed_deleted')),
  reconciler_id text check (btrim(reconciler_id) <> ''),
  reconciled_by text check (btrim(reconciled_by) <> ''),
  reconciled_at timestamptz,
  reconciliation_note text check (
    char_length(btrim(reconciliation_note)) between 1 and 500
    and replace(reconciliation_note, chr(10), '') !~ '[[:cntrl:]]'
  ),
  check (
    (status = 'pending' and reviewer_id is null and reviewed_by is null and reviewed_at is null and review_note is null)
    or (status <> 'pending' and nullif(btrim(reviewer_id), '') is not null
      and nullif(btrim(reviewed_by), '') is not null and reviewed_at is not null)
  ),
  check (status <> 'declined' or review_note is not null),
  check (
    (status = 'reconciled' and reconciliation_disposition is not null and reconciler_id is not null
      and reconciled_by is not null and reconciled_at is not null and reconciliation_note is not null)
    or (status <> 'reconciled' and reconciliation_disposition is null and reconciler_id is null
      and reconciled_by is null and reconciled_at is null and reconciliation_note is null)
  ),
  check (
    jsonb_typeof(target) = 'object'
    and coalesce(target ->> 'kind' in (
      'event', 'project', 'expense', 'record', 'meeting', 'officer', 'message',
      'payable', 'payment_submission', 'attendance_event', 'attendance_excuse',
      'legacy-document', 'uploaded-document'
    ), false)
    and coalesce(target ->> 'id' ~ '^[A-Za-z0-9._:-]{1,128}$', false)
    and coalesce(char_length(btrim(target ->> 'label')) between 1 and 2048, false)
    and (term_id is not null) = (target ->> 'kind' in (
      'project', 'expense', 'record', 'meeting', 'officer', 'legacy-document', 'uploaded-document'
    ))
    and (term_id is null or term_id ~ '^[A-Za-z0-9._:-]{1,128}$')
    and case
      when target ->> 'kind' = 'legacy-document' then coalesce(
        target ->> 'section' in ('finances', 'records') and target ->> 'termId' = term_id, false
      )
      when target ->> 'kind' = 'uploaded-document' then coalesce(
        target -> 'parent' ->> 'section' in ('finances', 'meetings', 'projects')
        and target -> 'parent' ->> 'id' ~ '^[A-Za-z0-9._:-]{1,128}$', false
      )
      when target ->> 'kind' in ('payable', 'payment_submission', 'attendance_event', 'attendance_excuse')
        then coalesce(jsonb_typeof(target -> 'version') = 'number', false)
      else coalesce(jsonb_typeof(target -> 'version') = 'string', false)
    end
  )
);

-- A closed reconciliation keeps the claim's target reserved. An original runner
-- may still be finishing and its deletion or storage effects may be partial.
create unique index admin_deletion_approvals_one_reserved_per_target
  on public.admin_deletion_approvals (
    (target ->> 'kind'), (target ->> 'id'), (coalesce(term_id, '')),
    (coalesce(target ->> 'section', target -> 'parent' ->> 'section', ''))
  ) where status in ('pending', 'processing', 'reconciled');
create index admin_deletion_approvals_requested
  on public.admin_deletion_approvals (requested_at desc, id desc);

alter table public.admin_deletion_approvals enable row level security;
revoke all on public.admin_deletion_approvals from public, anon, authenticated, service_role;
grant select on public.admin_deletion_approvals to service_role;

create function public.admin_enqueue_deletion_approval(
  p_target jsonb, p_term_id text, p_reason text, p_owner_id text, p_requested_by text
) returns uuid
language sql security definer set search_path = '' as $$
  insert into public.admin_deletion_approvals (target, term_id, reason, owner_id, requested_by)
  values (p_target, p_term_id, p_reason, p_owner_id, p_requested_by)
  on conflict do nothing
  returning id;
$$;

create function public.admin_transition_deletion_approval(
  p_id uuid, p_from text, p_to text, p_reviewer_id text, p_reviewed_by text, p_note text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(
    (p_from = 'pending' and p_to in ('processing', 'declined'))
    or (p_from = 'processing' and p_to in ('approved', 'failed', 'processing')), false
  ) then
    return false;
  end if;

  update public.admin_deletion_approvals
  set status = p_to,
      reviewer_id = case when p_from = 'pending' then p_reviewer_id else reviewer_id end,
      reviewed_by = case when p_from = 'pending' then p_reviewed_by else reviewed_by end,
      reviewed_at = case when p_from = 'pending' then clock_timestamp() else reviewed_at end,
      review_note = coalesce(p_note, review_note)
  where id = p_id and status = p_from;
  return found;
end;
$$;

create function public.admin_reconcile_deletion_approval(
  p_id uuid, p_confirmation text, p_disposition text, p_note text,
  p_reconciler_id text, p_reconciled_by text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_deletion_approvals
  set status = 'reconciled',
      reconciliation_disposition = p_disposition,
      reconciler_id = p_reconciler_id,
      reconciled_by = p_reconciled_by,
      reconciled_at = clock_timestamp(),
      reconciliation_note = p_note
  where id = p_id and status = 'processing'
    and reviewed_at <= clock_timestamp() - interval '15 minutes'
    and (target ->> 'label') collate pg_catalog."C" = p_confirmation;
  return found;
end;
$$;

revoke all on function public.admin_enqueue_deletion_approval(jsonb, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_transition_deletion_approval(uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_reconcile_deletion_approval(uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_enqueue_deletion_approval(jsonb, text, text, text, text)
  to service_role;
grant execute on function public.admin_transition_deletion_approval(uuid, text, text, text, text, text)
  to service_role;
grant execute on function public.admin_reconcile_deletion_approval(uuid, text, text, text, text, text)
  to service_role;

notify pgrst, 'reload schema';

commit;
