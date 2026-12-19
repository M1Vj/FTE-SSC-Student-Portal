begin;

create or replace function public.guard_expense_correction()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'Voided' then
    raise exception 'Voided expenses can''t be corrected. Log a corrected expense instead.'
      using errcode = 'PT409', hint = 'expense_voided';
  end if;
  if new.receipt is distinct from old.receipt and (
    old.status <> 'Approved' or old.posted_on is not null
    or new.status <> 'Approved' or new.posted_on is not null
    or new.term_id is distinct from old.term_id
  ) then
    raise exception 'Only draft receipt numbers can be changed.' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_expense_correction() from public, anon, authenticated;

drop trigger if exists expenses_guard_correction on public.expenses;
create trigger expenses_guard_correction
  before update of receipt, description, category, transacted_on, amount_cents, file_path
  on public.expenses for each row execute function public.guard_expense_correction();

create or replace function public.reject_admin_audit_log_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_setting('fte.hard_delete_audit', true) = 'on' and current_user = (
    select pg_get_userbyid(proowner) from pg_proc
    where oid = to_regprocedure('public.admin_hard_delete(text,text,text,timestamptz,text,text)')
  ) then
    return case when TG_OP = 'DELETE' then OLD else NEW end;
  end if;
  if TG_TABLE_NAME = 'admin_audit_log' and TG_OP = 'UPDATE' and pg_trigger_depth() = 2
    and current_setting('fte.rename_receipt_audit', true) = 'on'
    and current_user = (
      select pg_get_userbyid(proowner) from pg_proc
      where oid = to_regprocedure('public.sync_project_receipt_spend()')
    )
    and (to_jsonb(OLD) ->> 'entity_type') in ('expense', 'expenses')
    and (to_jsonb(NEW) - 'entity_id') = (to_jsonb(OLD) - 'entity_id')
  then
    return NEW;
  end if;
  raise exception 'admin_audit_log is append-only';
end;
$$;

create or replace function public.sync_project_receipt_spend()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  renamed boolean := old.receipt is distinct from new.receipt;
  audit_prior text;
begin
  perform pg_advisory_xact_lock(hashtextextended('project_receipts:' || new.term_id, 0));

  if renamed then
    audit_prior := current_setting('fte.rename_receipt_audit', true);
    perform set_config('fte.rename_receipt_audit', 'on', true);
    update public.admin_audit_log audit
      set entity_id = new.receipt
      where audit.entity_type in ('expense', 'expenses') and audit.entity_id = old.receipt
        and coalesce(audit."after" ->> 'term_id', audit."before" ->> 'term_id') = old.term_id;
    perform set_config('fte.rename_receipt_audit', coalesce(audit_prior, ''), true);
  end if;

  update public.projects as project
    set details = (
      case when renamed then (project.details - 'linkedReceipt') || jsonb_build_object(
        'linkedReceipts', to_jsonb(array_replace(
          public.project_receipt_ids(project.details), old.receipt, new.receipt
        ))
      ) else project.details end
    ) || jsonb_build_object('budgetSpentCents', (
      select sum(expense.amount_cents)
        from public.expenses as expense
        where expense.term_id = new.term_id
          and expense.receipt = any(array_replace(
            public.project_receipt_ids(project.details), old.receipt, new.receipt
          ))
    ))
    where project.term_id = new.term_id
      and old.receipt = any(public.project_receipt_ids(project.details));
  return new;
end;
$$;

drop trigger if exists expenses_sync_project_receipt_spend on public.expenses;
create trigger expenses_sync_project_receipt_spend
  after update of receipt, amount_cents on public.expenses
  for each row when (old.receipt is distinct from new.receipt
    or old.amount_cents is distinct from new.amount_cents)
  execute function public.sync_project_receipt_spend();

commit;
