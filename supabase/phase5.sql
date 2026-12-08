-- EJ GRPHX Orders & Sales System — Phase 5 (Audited expense corrections)
-- Run AFTER phase4.sql, once, in Supabase > SQL Editor.

alter table expenses
  add column if not exists payee text,
  add column if not exists last_edit_reason text,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references profiles(id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'expenses_payee_length_check'
  ) then
    alter table expenses
      add constraint expenses_payee_length_check check (payee is null or length(payee) <= 120);
  end if;
end $$;

create or replace function edit_expense(
  expense_id uuid,
  new_category expense_category,
  new_description text,
  new_amount numeric,
  new_method pay_method,
  new_reference text,
  new_expense_date date,
  new_payee text,
  edit_reason text
) returns void
  language plpgsql security definer set search_path = public as $$
declare
  e expenses%rowtype;
  sensitive boolean;
  needs_approval boolean;
begin
  if not can_manage() then
    raise exception 'Only the owner or a manager can correct expenses.';
  end if;
  if coalesce(trim(edit_reason), '') = '' then
    raise exception 'Give a reason for correcting the expense.';
  end if;
  if length(trim(edit_reason)) > 500 then
    raise exception 'Correction reason must be 500 characters or fewer.';
  end if;
  if new_category is null or new_method is null then
    raise exception 'Choose a category and payment method.';
  end if;
  if coalesce(trim(new_description), '') = '' then
    raise exception 'Description is required.';
  end if;
  if new_amount is null or new_amount <= 0 then
    raise exception 'Amount must be greater than zero.';
  end if;
  if new_expense_date is null or new_expense_date > current_date then
    raise exception 'Expense date cannot be in the future.';
  end if;
  if length(coalesce(new_payee, '')) > 120 then
    raise exception 'Payee must be 120 characters or fewer.';
  end if;

  select * into e from expenses where id = expense_id for update;
  if not found then
    raise exception 'Expense not found.';
  end if;
  if not can_see_branch(e.branch_id) then
    raise exception 'Expense not found.';
  end if;
  if e.status = 'Voided' then
    raise exception 'Voided expenses are locked and cannot be edited.';
  end if;

  sensitive := expense_is_sensitive(new_category, new_amount);
  needs_approval := sensitive and my_role() <> 'owner';

  update expenses set
    category = new_category,
    description = trim(new_description),
    amount = new_amount,
    method = new_method,
    reference = nullif(trim(new_reference), ''),
    payee = nullif(trim(new_payee), ''),
    expense_date = new_expense_date,
    is_sensitive = sensitive,
    status = case when needs_approval then 'Pending Approval'::expense_status else 'Approved'::expense_status end,
    approved_by = case when needs_approval then null else auth.uid() end,
    decided_at = case when needs_approval then null else now() end,
    reject_reason = null,
    last_edit_reason = trim(edit_reason),
    updated_at = now(),
    updated_by = auth.uid()
  where id = expense_id;
end $$;

revoke all on function edit_expense(uuid, expense_category, text, numeric, pay_method, text, date, text, text) from public, anon;
grant execute on function edit_expense(uuid, expense_category, text, numeric, pay_method, text, date, text, text) to authenticated;
