-- EJ GRPHX Orders & Sales System — Phase 22 (faster shared inventory counts and Job Order listing)
-- Run AFTER phase21.sql in Supabase SQL Editor.

begin;

create index if not exists inventory_items_low_stock_count_idx
  on public.inventory_items (branch_id)
  include (stock_qty, reorder_level)
  where active and stock_qty > 0 and reorder_level > 0;

create index if not exists job_orders_branch_created_at_idx
  on public.job_orders (branch_id, created_at desc);

create or replace function public.low_stock_count()
returns bigint
  language sql stable security invoker set search_path = public as $$
    select count(*)
    from public.inventory_items
    where branch_id = public.my_branch()
      and active
      and stock_qty > 0
      and reorder_level > 0
      and stock_qty <= reorder_level
  $$;

revoke all on function public.low_stock_count() from public, anon;
grant execute on function public.low_stock_count() to authenticated;

commit;
