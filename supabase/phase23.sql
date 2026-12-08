-- Phase 23: editable production material prices and order-time costing snapshots.
-- Run after phase22.sql in Supabase SQL Editor.

alter table production_costs
  add column materials_cost numeric(12,2) check (materials_cost is null or materials_cost >= 0),
  add column materials_cost_status text not null default 'legacy'
    check (materials_cost_status in ('legacy', 'complete', 'missing_recipe')),
  add column materials_cost_details jsonb not null default '[]'::jsonb
    check (jsonb_typeof(materials_cost_details) = 'array'),
  add column materials_cost_missing_products text[] not null default '{}';

create table production_cost_recipes (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  product_category text not null check (length(trim(product_category)) between 1 and 100),
  inventory_item_id uuid not null references inventory_items(id),
  quantity_per_product numeric(12,4) not null check (quantity_per_product > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, product_category, inventory_item_id)
);
create index production_cost_recipes_branch_product_idx
  on production_cost_recipes (branch_id, product_category);

alter table production_cost_recipes enable row level security;

create policy production_cost_recipes_read on production_cost_recipes for select to authenticated
  using (can_sell() and can_see_branch(branch_id));
create policy production_cost_recipes_manage on production_cost_recipes for all to authenticated
  using (my_role() = 'owner' and can_see_branch(branch_id))
  with check (
    my_role() = 'owner'
    and can_see_branch(branch_id)
    and exists (
      select 1 from inventory_items i
      where i.id = inventory_item_id
        and i.branch_id = production_cost_recipes.branch_id
    )
  );

grant select, insert, update, delete on production_cost_recipes to authenticated;

create function snapshot_job_order_material_costs(jo uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare
  order_branch uuid;
  order_created_at timestamptz;
  missing_products text[];
  detail_rows jsonb;
  calculated_cost numeric(12,2);
begin
  if not can_sell() then raise exception 'You are not allowed to create Job Orders.'; end if;

  select branch_id, created_at into order_branch, order_created_at
  from job_orders where id = jo;
  if not found or not can_see_branch(order_branch) then raise exception 'Job Order not found.'; end if;
  if order_created_at < now() - interval '15 minutes' then
    raise exception 'Automatic costing can only be captured when a new Job Order is created.';
  end if;
  if exists (select 1 from production_costs where job_order_id = jo) then
    raise exception 'Production costing has already been captured for this Job Order.';
  end if;

  select coalesce(array_agg(distinct line.product_category order by line.product_category), '{}')
  into missing_products
  from job_order_items line
  where line.job_order_id = jo
    and not exists (
      select 1
      from production_cost_recipes recipe
      join inventory_items material
        on material.id = recipe.inventory_item_id
       and material.branch_id = recipe.branch_id
       and material.active
      where recipe.branch_id = order_branch
        and recipe.product_category = line.product_category
    );

  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_category', line.product_category,
          'material_name', material.name,
          'quantity', round(line.quantity * recipe.quantity_per_product, 4),
          'unit', material.unit,
          'unit_cost', material.unit_cost,
          'total_cost', round(line.quantity * recipe.quantity_per_product * material.unit_cost, 2)
        )
        order by line.product_category, material.name
      ),
      '[]'::jsonb
    ),
    round(coalesce(sum(round(line.quantity * recipe.quantity_per_product * material.unit_cost, 2)), 0), 2)
  into detail_rows, calculated_cost
  from job_order_items line
  join production_cost_recipes recipe
    on recipe.branch_id = order_branch
   and recipe.product_category = line.product_category
  join inventory_items material
    on material.id = recipe.inventory_item_id
   and material.branch_id = recipe.branch_id
   and material.active
  where line.job_order_id = jo;

  insert into production_costs (
    job_order_id,
    materials_cost,
    materials_cost_status,
    materials_cost_details,
    materials_cost_missing_products,
    updated_at,
    updated_by
  ) values (
    jo,
    case when cardinality(missing_products) = 0 then calculated_cost else null end,
    case when cardinality(missing_products) = 0 then 'complete' else 'missing_recipe' end,
    detail_rows,
    missing_products,
    now(),
    auth.uid()
  );
end $$;

revoke all on function snapshot_job_order_material_costs(uuid) from public;
grant execute on function snapshot_job_order_material_costs(uuid) to authenticated;
