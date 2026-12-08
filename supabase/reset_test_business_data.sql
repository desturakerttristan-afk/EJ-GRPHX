-- Reset transaction and test-customer data while keeping accounts, branches,
-- settings, inventory items/prices, production recipes, and current stock.
-- Run in Supabase SQL Editor only after confirming the selected project.
--
-- This removes customers, job orders, payments, expenses, other cash-in,
-- production/delivery history, attachment metadata, inventory movement history,
-- and activity logs. It does not delete files from Supabase Storage.

begin;

-- Preserve each item's current on-hand balance while replacing movement history
-- with a single opening-stock movement.
create temporary table reset_inventory_stock on commit drop as
select id, branch_id, stock_qty as opening_qty
from public.inventory_items;

-- Delete dependent transaction records before their parent records.
delete from public.job_order_delivery_items;
delete from public.job_order_deliveries;
delete from public.record_attachments;
delete from public.payments;
delete from public.inventory_moves;
delete from public.production_logs;
delete from public.production_costs;
delete from public.job_order_status_history;
delete from public.job_order_items;
delete from public.job_orders;
delete from public.customers;
delete from public.expenses;
delete from public.other_cash_in;
delete from public.inventory_move_rounding_archive;

-- SQL Editor has no signed-in app user, so bypass the movement trigger's
-- branch-authorization check for these maintenance-only opening movements.
alter table public.inventory_moves disable trigger move_before_insert;
insert into public.inventory_moves (item_id, branch_id, kind, qty_change, reason)
select
  id,
  branch_id,
  'Stock In'::public.stock_kind,
  opening_qty,
  'Opening balance retained after transaction reset'
from reset_inventory_stock
where opening_qty > 0;
alter table public.inventory_moves enable trigger move_before_insert;

-- Remove audit entries created by deletions and inventory reconstruction.
delete from public.activity_log;

-- Start customer, Job Order, receipt, and expense numbers over from 1.
alter sequence public.customer_seq restart with 1;
alter sequence public.jo_seq restart with 1;
alter sequence public.receipt_seq restart with 1;
alter sequence public.expense_seq restart with 1;

commit;

-- Verify that transaction records are empty and inventory items are retained.
select 'customers' as table_name, count(*) as remaining_rows from public.customers
union all select 'job_orders', count(*) from public.job_orders
union all select 'payments', count(*) from public.payments
union all select 'expenses', count(*) from public.expenses
union all select 'other_cash_in', count(*) from public.other_cash_in
union all select 'inventory_items', count(*) from public.inventory_items
union all select 'production_cost_recipes', count(*) from public.production_cost_recipes;
