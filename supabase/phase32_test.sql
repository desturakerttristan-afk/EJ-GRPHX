-- Phase 32 self-check. Run after phase32.sql in Supabase SQL Editor.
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
  d uuid := gen_random_uuid();
  p uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  customer_id uuid;
  item_id uuid;
  design_order uuid;
  production_order uuid;
  pending_order uuid;
begin
  insert into branches (name) values ('TEST PHASE 32') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase32-owner@test.local'),
    (m, 'phase32-manager@test.local'),
    (d, 'phase32-designer@test.local'),
    (p, 'phase32-production@test.local'),
    (c, 'phase32-cashier@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 32 Owner', 'owner', b),
    (m, 'Phase 32 Manager', 'manager', b),
    (d, 'Phase 32 Designer', 'designer', b),
    (p, 'Phase 32 Production', 'production', b),
    (c, 'Phase 32 Cashier', 'cashier', b);
  insert into t_ids values
    ('owner', o), ('manager', m), ('designer', d), ('production', p), ('cashier', c);

  insert into customers (name, branch_id, created_by)
  values ('Phase 32 Test Customer', b, o) returning id into customer_id;
  insert into inventory_items (branch_id, name, category, unit, unit_cost)
  values (b, 'Phase 32 Test Fabric', 'TEST', 'm', 10) returning id into item_id;
  insert into production_cost_recipes (branch_id, product_category, inventory_item_id, quantity_per_product)
  values (b, 'Phase 32 Test Jersey', item_id, 1);
  insert into t_items values ('fabric', item_id);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'Design Preparation', 'Design') returning id into design_order;
  insert into t_orders values ('design', design_order);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'For Approval', 'Manager Approval') returning id into production_order;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (production_order, 'Phase 32 Test Jersey', 1, 100);
  insert into t_orders values ('manager_approval', production_order);

  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'Confirmed', 'Pending') returning id into pending_order;
  insert into t_orders values ('pending', pending_order);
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
  design_id uuid := (select id from t_orders where name = 'design');
  production_id uuid := (select id from t_orders where name = 'manager_approval');
  pending_id uuid := (select id from t_orders where name = 'pending');
  item_id uuid := (select id from t_items where name = 'fabric');
  denied boolean;
begin
  perform pg_temp.act('production');
  insert into production_logs (job_order_id, stage, completed_qty)
  values (design_id, 'Design', 1);

  perform pg_temp.act('designer');
  denied := false;
  begin
    perform set_stage(design_id, 'Manager Approval');
  exception when others then
    denied := true;
  end;
  assert denied, 'another staff member''s work entry must not satisfy the approver requirement';
  assert (select stage from job_orders where id = design_id) = 'Design',
    'a failed approval must leave the stage unchanged';

  insert into production_logs (job_order_id, stage, completed_qty)
  values (design_id, 'Design', 1);
  perform set_stage(design_id, 'Manager Approval');
  assert (select stage from job_orders where id = design_id) = 'Manager Approval',
    'the approver can advance after recording their own work entry';

  perform pg_temp.act('manager');
  insert into inventory_moves (item_id, kind, qty_change, reason)
  values (item_id, 'Stock In', 1, 'Phase 32 test opening stock');
  perform set_stage(production_id, 'Printing Preparation');
  assert (select stage from job_orders where id = production_id) = 'Printing Preparation',
    'Manager Approval does not require a work entry';

  perform pg_temp.act('cashier');
  perform set_stage(pending_id, 'Design');
  assert (select stage from job_orders where id = pending_id) = 'Design',
    'Pending does not require a work entry';

  raise notice 'PASS approver-specific work entries are required for work-stage approvals';
end $$;

reset role;
rollback;
