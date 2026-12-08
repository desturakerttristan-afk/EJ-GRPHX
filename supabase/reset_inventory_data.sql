-- Remove all inventory items, stock movement history, and production recipes.
-- This does not delete accounts, branches, other settings, or transactions.

begin;

delete from public.production_cost_recipes;
delete from public.inventory_moves;
delete from public.inventory_move_rounding_archive;
delete from public.inventory_items;

-- Remove audit entries created by the inventory deletions.
delete from public.activity_log;

commit;

select 'inventory_items' as table_name, count(*) as remaining_rows
from public.inventory_items
union all
select 'inventory_moves', count(*) from public.inventory_moves
union all
select 'production_cost_recipes', count(*) from public.production_cost_recipes;
