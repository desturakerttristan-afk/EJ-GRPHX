-- Phase 16 self-check. Run after phase16.sql in Supabase > SQL Editor.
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
  d uuid := gen_random_uuid();
  p uuid := gen_random_uuid();
  customer_id uuid;
  jo uuid;
  unpaid_jo uuid;
  item_id uuid;
begin
  insert into branches (name) values ('TEST PHASE 16') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase16-owner@test.local'),
    (m, 'phase16-manager@test.local'),
    (c, 'phase16-cashier@test.local'),
    (d, 'phase16-designer@test.local'),
    (p, 'phase16-production@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 16 Owner', 'owner', b),
    (m, 'Phase 16 Manager', 'manager', b),
    (c, 'Phase 16 Cashier', 'cashier', b),
    (d, 'Phase 16 Designer', 'designer', b),
    (p, 'Phase 16 Production', 'production', b);
  insert into t_ids values ('o', o), ('m', m), ('c', c), ('d', d), ('p', p);

  insert into customers (name, branch_id, created_by)
  values ('Phase 16 Test Customer', b, o) returning id into customer_id;
  insert into job_orders (customer_id, branch_id, status)
  values (customer_id, b, 'Confirmed') returning id into jo;
  insert into job_orders (customer_id, branch_id)
  values (customer_id, b) returning id into unpaid_jo;
  insert into t_orders values ('confirmed', jo), ('unpaid', unpaid_jo);
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo, 'Test Item', 1, 100) returning id into item_id;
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
  jo_id uuid := (select id from t_orders where name = 'confirmed');
  unpaid_id uuid := (select id from t_orders where name = 'unpaid');
  item_id uuid := (select id from t_orders where name = 'item');
  ok boolean;
begin
  perform pg_temp.act('d');
  ok := false;
  begin perform set_stage(unpaid_id, 'Design'); exception when others then ok := true; end;
  assert ok, 'designer must not approve Pending';
  raise notice 'PASS only cashier can approve Pending';

  perform pg_temp.act('c');
  ok := false;
  begin perform set_stage(unpaid_id, 'Design'); exception when others then ok := true; end;
  assert ok, 'Pending must wait for downpayment confirmation';
  raise notice 'PASS Pending cannot advance before downpayment';

  ok := false;
  begin perform set_stage(jo_id, 'Printing'); exception when others then ok := true; end;
  assert ok, 'stage approvals must not skip Design';
  raise notice 'PASS approvals cannot skip stages';

  ok := false;
  begin update job_orders set stage = 'Printing' where id = jo_id; exception when others then ok := true; end;
  assert ok, 'users must not update stages directly';
  raise notice 'PASS stages cannot be edited outside the approval function';

  perform set_stage(jo_id, 'Design');
  assert (select stage from job_orders where id = jo_id) = 'Design', 'cashier advances Pending to Design';
  raise notice 'PASS cashier approves a confirmed Pending order';

  perform pg_temp.act('p');
  ok := false;
  begin perform set_stage(jo_id, 'Printing Preparation'); exception when others then ok := true; end;
  assert ok, 'production must not approve Design';
  raise notice 'PASS only designer can approve Design';

  perform pg_temp.act('d');
  perform set_stage(jo_id, 'Printing Preparation');
  perform pg_temp.act('m');
  perform set_stage(jo_id, 'Printing');
  raise notice 'PASS designer approves Design and manager can override the next stage';

  perform pg_temp.act('d');
  ok := false;
  begin perform set_stage(jo_id, 'Sublimation Printing'); exception when others then ok := true; end;
  assert ok, 'designer must not approve production stages';
  raise notice 'PASS only production can approve production stages';

  perform pg_temp.act('p');
  perform set_stage(jo_id, 'Sublimation Printing');
  perform set_stage(jo_id, 'Cutting');
  perform set_stage(jo_id, 'Heat Press');
  perform set_stage(jo_id, 'Sewing');
  perform set_stage(jo_id, 'Quality Control');
  perform set_stage(jo_id, 'Packing');
  perform set_stage(jo_id, 'Completed');
  perform pg_temp.act('m');
  perform set_stage(jo_id, 'Delivery / Release');
  raise notice 'PASS production approves stages in order; manager advances to delivery';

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
  assert ok, 'production must not record a delivery';
  raise notice 'PASS production cannot record delivery';

  perform pg_temp.act('m');
  perform record_job_order_delivery(
    jo_id,
    jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', '1')),
    current_date,
    null
  );
  assert (select status from job_orders where id = jo_id) = 'Completed',
    'manager delivery completes a fully released order';
  raise notice 'PASS manager records final delivery';
end $$;

reset role;
rollback;
