-- Phase 30 self-check. Run after phase30.sql in Supabase SQL Editor.
-- Creates temporary test data and rolls everything back.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;
create temp table t_orders (name text primary key, id uuid);
grant all on t_orders to authenticated;
create temp table t_items (name text primary key, id uuid);
grant all on t_items to authenticated;

do $$
declare
  b uuid;
  o uuid := gen_random_uuid();
  m uuid := gen_random_uuid();
  customer_id uuid;
  item_id uuid;
  successful_order uuid;
  insufficient_order uuid;
  missing_recipe_order uuid;
begin
  insert into branches (name) values ('TEST PHASE 30') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase30-owner@test.local'),
    (m, 'phase30-manager@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 30 Owner', 'owner', b),
    (m, 'Phase 30 Manager', 'manager', b);
  insert into t_ids values ('owner', o), ('manager', m);

  insert into customers (name, branch_id, created_by)
  values ('Phase 30 Test Customer', b, o) returning id into customer_id;
  insert into inventory_items (branch_id, name, category, unit, unit_cost)
  values (b, 'Phase 30 Test Fabric', 'TEST', 'm', 10) returning id into item_id;
  insert into t_items values ('fabric', item_id);
  insert into production_cost_recipes (branch_id, product_category, inventory_item_id, quantity_per_product)
  values (b, 'Phase 30 Test Jersey', item_id, 1.5);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'For Approval', 'Manager Approval') returning id into successful_order;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (successful_order, 'Phase 30 Test Jersey', 2, 100);
  insert into t_orders values ('success', successful_order);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'For Approval', 'Manager Approval') returning id into insufficient_order;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (insufficient_order, 'Phase 30 Test Jersey', 6, 100);
  insert into t_orders values ('insufficient', insufficient_order);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'For Approval', 'Manager Approval') returning id into missing_recipe_order;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (missing_recipe_order, 'Phase 30 Unconfigured Product', 1, 100);
  insert into t_orders values ('missing_recipe', missing_recipe_order);
end $$;

create function pg_temp.act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from t_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select id::text from t_ids where name = who), true);
end $$;
grant execute on function pg_temp.act(text) to authenticated;

set local role authenticated;

do $$
declare
  item_id uuid := (select id from t_items where name = 'fabric');
  success_id uuid := (select id from t_orders where name = 'success');
  insufficient_id uuid := (select id from t_orders where name = 'insufficient');
  missing_recipe_id uuid := (select id from t_orders where name = 'missing_recipe');
  denied boolean;
begin
  perform pg_temp.act('manager');
  insert into inventory_moves (item_id, kind, qty_change, reason)
  values (item_id, 'Stock In', 10.5, 'Phase 30 test opening stock');

  perform snapshot_job_order_material_costs(success_id);
  perform snapshot_job_order_material_costs(insufficient_id);
  perform snapshot_job_order_material_costs(missing_recipe_id);

  assert (
    select materials_cost_details -> 0 ->> 'inventory_item_id'
    from production_costs where job_order_id = success_id
  ) = item_id::text, 'cost snapshots must retain the inventory item ID';

  perform set_stage(success_id, 'Printing Preparation');
  assert (select stock_qty from inventory_items where id = item_id) = 7.5,
    'production start must deduct recipe quantities including decimals';
  assert (
    select sum(qty_change) from inventory_moves
    where job_order_id = success_id and kind = 'Stock Out'
  ) = -3, 'automatic stock-out history must be linked to the Job Order';

  denied := false;
  begin
    perform set_stage(insufficient_id, 'Printing Preparation');
  exception when others then
    denied := true;
  end;
  assert denied, 'production must not start when recipe quantities exceed stock';
  assert (select stage from job_orders where id = insufficient_id) = 'Manager Approval',
    'an insufficient-stock failure must leave the order at Manager Approval';
  assert (select stock_qty from inventory_items where id = item_id) = 7.5,
    'an insufficient-stock failure must not partially deduct stock';
  assert not exists (
    select 1 from inventory_moves where job_order_id = insufficient_id and kind = 'Stock Out'
  ), 'an insufficient-stock failure must not leave partial movement records';

  denied := false;
  begin
    perform set_stage(missing_recipe_id, 'Printing Preparation');
  exception when others then
    denied := true;
  end;
  assert denied, 'production must not start when a product has no active material recipe';
  assert (select stage from job_orders where id = missing_recipe_id) = 'Manager Approval',
    'a missing-recipe failure must leave the order at Manager Approval';

  raise notice 'PASS automatic decimal inventory deduction and failure rollback';
end $$;

reset role;
rollback;
