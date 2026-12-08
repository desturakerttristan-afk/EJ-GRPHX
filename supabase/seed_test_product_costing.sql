-- Demo-only material prices and recipes for testing automatic product costing.
-- Run after phase23.sql and phase26.sql. Creates clearly labeled TEST items in
-- each branch and is safe to run more than once. Sample prices/quantities only.

insert into public.inventory_items (branch_id, name, category, unit, unit_cost)
select b.id, sample.name, 'TEST - Production Material', sample.unit, sample.unit_cost
from public.branches b
cross join (values
  ('TEST - Fabric', 'm', 100.00::numeric),
  ('TEST - Sublimation Paper', 'sheet', 20.00::numeric),
  ('TEST - Ink', 'ml', 1.00::numeric)
) as sample(name, unit, unit_cost)
on conflict (branch_id, name) do update
set category = excluded.category,
    unit = excluded.unit,
    unit_cost = excluded.unit_cost,
    active = true;

insert into public.production_cost_recipes
  (branch_id, product_category, inventory_item_id, quantity_per_product)
select pc.branch_id, recipe.product_category, item.id, recipe.quantity_per_product
from public.product_categories pc
join public.inventory_items item
  on item.branch_id = pc.branch_id
cross join (values
  ('Basketball Jersey', 'TEST - Fabric', 1.5000::numeric),
  ('Basketball Jersey', 'TEST - Sublimation Paper', 1.0000::numeric),
  ('Basketball Jersey', 'TEST - Ink', 10.0000::numeric),
  ('Shorts', 'TEST - Fabric', 1.0000::numeric),
  ('Shorts', 'TEST - Sublimation Paper', 0.5000::numeric),
  ('Shorts', 'TEST - Ink', 6.0000::numeric),
  ('Volleyball Jersey', 'TEST - Fabric', 1.5000::numeric),
  ('Volleyball Jersey', 'TEST - Sublimation Paper', 1.0000::numeric),
  ('Volleyball Jersey', 'TEST - Ink', 10.0000::numeric),
  ('Polo Shirt', 'TEST - Fabric', 1.2000::numeric),
  ('Polo Shirt', 'TEST - Sublimation Paper', 1.0000::numeric),
  ('Polo Shirt', 'TEST - Ink', 8.0000::numeric),
  ('T-Shirt', 'TEST - Fabric', 1.0000::numeric),
  ('T-Shirt', 'TEST - Sublimation Paper', 1.0000::numeric),
  ('T-Shirt', 'TEST - Ink', 7.0000::numeric),
  ('Jacket / Warmer', 'TEST - Fabric', 2.0000::numeric),
  ('Jacket / Warmer', 'TEST - Sublimation Paper', 1.5000::numeric),
  ('Jacket / Warmer', 'TEST - Ink', 12.0000::numeric),
  ('Cap / Accessories', 'TEST - Fabric', 0.5000::numeric),
  ('Cap / Accessories', 'TEST - Sublimation Paper', 0.5000::numeric),
  ('Cap / Accessories', 'TEST - Ink', 4.0000::numeric),
  ('Other', 'TEST - Fabric', 1.0000::numeric),
  ('Other', 'TEST - Sublimation Paper', 1.0000::numeric),
  ('Other', 'TEST - Ink', 5.0000::numeric)
) as recipe(product_category, material_name, quantity_per_product)
where pc.name = recipe.product_category
  and pc.active
  and item.name = recipe.material_name
on conflict (branch_id, product_category, inventory_item_id) do update
set quantity_per_product = excluded.quantity_per_product,
    updated_at = now();

-- Sample material cost per unit: Basketball Jersey = PHP 180; Shorts = PHP 116;
-- Volleyball Jersey = PHP 180; Polo Shirt = PHP 148; T-Shirt = PHP 127;
-- Jacket / Warmer = PHP 242; Cap / Accessories = PHP 64; Other = PHP 125.
