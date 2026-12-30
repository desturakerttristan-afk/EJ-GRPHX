-- Allow managers to approve and reject pending expenses.
-- Admins and managers can decide expenses in their assigned branch.
-- Managers cannot approve or reject their own expense entry.

create or replace function public.approve_expense(exp uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare
  e public.expenses%rowtype;
begin
  if my_role() not in ('owner', 'manager') then
    raise exception 'Only an admin or manager can approve expenses.';
  end if;
  select * into e from public.expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  if e.submitted_by = auth.uid() and my_role() <> 'owner' then
    raise exception 'You cannot approve your own expense. Ask the admin or another manager.';
  end if;
  update public.expenses
  set status = 'Approved', approved_by = auth.uid(), decided_at = now()
  where id = exp;
end
$$;

create or replace function public.reject_expense(exp uuid, reason text) returns void
  language plpgsql security definer set search_path = public as $$
declare
  e public.expenses%rowtype;
begin
  if my_role() not in ('owner', 'manager') then
    raise exception 'Only an admin or manager can reject expenses.';
  end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
  select * into e from public.expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  if e.submitted_by = auth.uid() and my_role() <> 'owner' then
    raise exception 'You cannot reject your own expense. Ask the admin or another manager.';
  end if;
  update public.expenses
  set status = 'Rejected', approved_by = auth.uid(), decided_at = now(), reject_reason = trim(reason)
  where id = exp;
end
$$;

revoke all on function public.approve_expense(uuid) from public, anon;
grant execute on function public.approve_expense(uuid) to authenticated;
revoke all on function public.reject_expense(uuid, text) from public, anon;
grant execute on function public.reject_expense(uuid, text) to authenticated;
