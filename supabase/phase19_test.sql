-- Phase 19 self-check. Run after phase19.sql in Supabase > SQL Editor.
-- Creates temporary users and orders, then rolls everything back.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;
create temp table t_orders (name text primary key, id uuid);
grant all on t_orders to authenticated;

do $$
declare
  b uuid;
  o uuid := gen_random_uuid();
  m uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  customer_id uuid;
  jo uuid;
  item_id uuid;
begin
  insert into branches (name) values ('TEST PHASE 19') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase19-owner@test.local'),
    (m, 'phase19-manager@test.local'),
    (c, 'phase19-cashier@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 19 Owner', 'owner', b),
    (m, 'Phase 19 Manager', 'manager', b),
    (c, 'Phase 19 Cashier', 'cashier', b);
  insert into t_ids values ('o', o), ('m', m), ('c', c);

  insert into customers (name, branch_id, created_by)
  values ('Phase 19 Test Customer', b, o) returning id into customer_id;
  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'Ready for Pickup', 'Completed') returning id into jo;
  insert into t_orders values ('delivery', jo);
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo, 'Test Item', 2, 100) returning id into item_id;
  insert into t_orders values ('item', item_id);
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
  jo_id uuid := (select id from t_orders where name = 'delivery');
  item_id uuid := (select id from t_orders where name = 'item');
  ok boolean;
begin
  perform pg_temp.act('c');
  assert not can_approve_production_stage('Delivery / Release'),
    'cashier must not approve Delivery / Release';
  ok := false;
  begin perform set_stage(jo_id, 'Delivery / Release'); exception when others then ok := true; end;
  assert ok, 'cashier must not advance into Delivery / Release';
  raise notice 'PASS cashier cannot access delivery stage approval';

  ok := false;
  begin
    perform record_job_order_delivery(
      jo_id,
      jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', '1')),
      current_date,
      null
    );
  exception when others then ok := true;
  end;
  assert ok, 'cashier must not record a delivery';
  assert not exists (select 1 from job_order_deliveries where job_order_id = jo_id),
    'a rejected cashier delivery must not be stored';
  raise notice 'PASS cashier cannot record delivery';

  perform pg_temp.act('m');
  perform set_stage(jo_id, 'Delivery / Release');
  perform record_job_order_delivery(
    jo_id,
    jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', '1')),
    current_date,
    null
  );
  assert (select status from job_orders where id = jo_id) = 'Partially Delivered',
    'manager partial delivery updates the order status';
  raise notice 'PASS manager can approve and record a partial delivery';

  perform pg_temp.act('o');
  assert can_approve_production_stage('Delivery / Release'),
    'owner must be allowed to approve Delivery / Release';
  perform record_job_order_delivery(
    jo_id,
    jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', '1')),
    current_date,
    null
  );
  assert (select status from job_orders where id = jo_id) = 'Completed',
    'owner delivery completes a fully released order';
  raise notice 'PASS owner can access and record final delivery';

  perform pg_temp.act('c');
  assert not exists (select 1 from job_order_deliveries where job_order_id = jo_id),
    'cashier must not read delivery records';
  assert not exists (
    select 1
    from job_order_delivery_items line
    join job_order_deliveries delivery on delivery.id = line.delivery_id
    where delivery.job_order_id = jo_id
  ), 'cashier must not read delivered item quantities';
  raise notice 'PASS cashier cannot read delivery records';
end $$;

reset role;
rollback;
