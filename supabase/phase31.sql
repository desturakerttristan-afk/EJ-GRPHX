-- Phase 31: install starter material items and recipes without inventing stock balances.
-- Run after phase30.sql in Supabase SQL Editor.
-- Sample unit costs and recipe quantities are starter values; verify them before production.

begin;

do $$
declare
  branch_row record;
  material record;
  source_id uuid;
  source_unit text;
  source_active boolean;
  target_id uuid;
  target_unit text;
  target_active boolean;
begin
  for branch_row in select id from public.branches loop
    for material in
      select * from (values
        ('TEST - Fabric', 'Fabric', 'm', 100.00::numeric),
        ('TEST - Sublimation Paper', 'Sublimation Paper', 'sheet', 20.00::numeric),
        ('TEST - Ink', 'Ink', 'ml', 1.00::numeric)
      ) as items(source_name, item_name, unit, unit_cost)
    loop
      select id, unit, active into source_id, source_unit, source_active
      from public.inventory_items
      where branch_id = branch_row.id and name = material.source_name;

      select id, unit, active into target_id, target_unit, target_active
      from public.inventory_items
      where branch_id = branch_row.id and name = material.item_name;

      if source_id is not null then
        if source_unit <> material.unit or not source_active then
          raise exception 'Cannot rename % in branch %: verify its unit and active status first.',
            material.source_name, branch_row.id;
        end if;
        if target_id is not null and target_id <> source_id then
          raise exception 'Cannot rename % to % in branch % because that inventory item already exists.',
            material.source_name, material.item_name, branch_row.id;
        end if;
        update public.inventory_items
        set name = material.item_name
        where id = source_id;
      elsif target_id is null then
        insert into public.inventory_items (branch_id, name, category, unit, unit_cost)
        values (branch_row.id, material.item_name, 'Production Material', material.unit, material.unit_cost);
      elsif target_unit <> material.unit or not target_active then
        raise exception 'Cannot use % in branch %: verify its unit and active status first.',
          material.item_name, branch_row.id;
      end if;
    end loop;
  end loop;
end $$;

insert into public.production_cost_recipes
  (branch_id, product_category, inventory_item_id, quantity_per_product)
select categories.branch_id, recipe.product_category, material.id, recipe.quantity_per_product
from (values
  ('Basketball Jersey', 'Fabric', 1.5000::numeric),
  ('Basketball Jersey', 'Sublimation Paper', 1.0000::numeric),
  ('Basketball Jersey', 'Ink', 10.0000::numeric),
  ('Shorts', 'Fabric', 1.0000::numeric),
  ('Shorts', 'Sublimation Paper', 0.5000::numeric),
  ('Shorts', 'Ink', 6.0000::numeric),
  ('Volleyball Jersey', 'Fabric', 1.5000::numeric),
  ('Volleyball Jersey', 'Sublimation Paper', 1.0000::numeric),
  ('Volleyball Jersey', 'Ink', 10.0000::numeric),
  ('Polo Shirt', 'Fabric', 1.2000::numeric),
  ('Polo Shirt', 'Sublimation Paper', 1.0000::numeric),
  ('Polo Shirt', 'Ink', 8.0000::numeric),
  ('T-Shirt', 'Fabric', 1.0000::numeric),
  ('T-Shirt', 'Sublimation Paper', 1.0000::numeric),
  ('T-Shirt', 'Ink', 7.0000::numeric),
  ('Jacket / Warmer', 'Fabric', 2.0000::numeric),
  ('Jacket / Warmer', 'Sublimation Paper', 1.5000::numeric),
  ('Jacket / Warmer', 'Ink', 12.0000::numeric),
  ('Cap / Accessories', 'Fabric', 0.5000::numeric),
  ('Cap / Accessories', 'Sublimation Paper', 0.5000::numeric),
  ('Cap / Accessories', 'Ink', 4.0000::numeric),
  ('Other', 'Fabric', 1.0000::numeric),
  ('Other', 'Sublimation Paper', 1.0000::numeric),
  ('Other', 'Ink', 5.0000::numeric)
) as recipe(product_category, material_name, quantity_per_product)
join public.product_categories categories
  on categories.name = recipe.product_category
 and categories.active
join public.inventory_items material
  on material.branch_id = categories.branch_id
 and material.name = recipe.material_name
 and material.active
on conflict (branch_id, product_category, inventory_item_id) do nothing;

commit;
