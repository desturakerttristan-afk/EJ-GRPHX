-- Phase 28: index dashboard/report filters and combine navigation badge counts.
-- Run after phase27.sql in Supabase SQL Editor.

begin;

create index if not exists job_orders_branch_order_date_summary_idx
  on public.job_orders (branch_id, order_date)
  include (total_amount, balance, status, customer_id);

create index if not exists payments_branch_paid_at_summary_idx
  on public.payments (branch_id, paid_at)
  include (amount, method);

create index if not exists expenses_branch_status_date_summary_idx
  on public.expenses (branch_id, status, expense_date)
  include (amount, category);

create index if not exists other_cash_in_branch_received_on_summary_idx
  on public.other_cash_in (branch_id, received_on)
  include (amount);

create index if not exists job_orders_branch_partial_balance_idx
  on public.job_orders (branch_id, payment_status)
  where balance > 0 and status <> 'Cancelled';

create or replace function public.sidebar_counts()
returns jsonb
  language sql stable security invoker set search_path = public as $$
    select jsonb_build_object(
      'lowStock', public.low_stock_count(),
      'pendingApproval', case when public.can_sell() then (
        select count(*)
        from public.expenses
        where branch_id = public.my_branch()
          and status = 'Pending Approval'
      ) else 0 end,
      'partialPayment', case when public.can_sell() then (
        select count(*)
        from public.job_orders
        where branch_id = public.my_branch()
          and payment_status = 'Partial'
          and balance > 0
          and status <> 'Cancelled'
      ) else 0 end
    )
  $$;

revoke all on function public.sidebar_counts() from public, anon;
grant execute on function public.sidebar_counts() to authenticated;

commit;
