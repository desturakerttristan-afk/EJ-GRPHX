-- EJ GRPHX Orders & Sales System — Phase 15 (Cashier expense entry, owner approval)
-- Run AFTER phase14.sql, once, in Supabase > SQL Editor.

begin;

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses for insert to authenticated
  with check (my_role() = 'cashier' and can_see_branch(branch_id));

create or replace function approve_expense(exp uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare e expenses%rowtype;
begin
  if my_role() is distinct from 'owner' then
    raise exception 'Only the owner can approve expenses.';
  end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  update expenses set status = 'Approved', approved_by = auth.uid(), decided_at = now() where id = exp;
end $$;

create or replace function reject_expense(exp uuid, reason text) returns void
  language plpgsql security definer set search_path = public as $$
declare e expenses%rowtype;
begin
  if my_role() is distinct from 'owner' then
    raise exception 'Only the owner can reject expenses.';
  end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  update expenses set status = 'Rejected', approved_by = auth.uid(), decided_at = now(), reject_reason = trim(reason)
  where id = exp;
end $$;

commit;
