-- Phase 7 self-check. Run in Supabase SQL Editor AFTER phase7.sql.
-- It creates temporary users and a Job Order, checks partial/full delivery, and ROLLS BACK.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare b uuid; o uuid := gen_random_uuid(); m uuid := gen_random_uuid(); p uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST DELIVERY') returning id into b;
  insert into auth.users (id, email) values
    (o, 'delivery-owner@test.local'),
    (m, 'delivery-manager@test.local'),
    (p, 'delivery-production@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Delivery Owner', 'owner', b),
    (m, 'Delivery Manager', 'manager', b),
    (p, 'Delivery Production', 'production', b);
  insert into t_ids values ('o', o), ('m', m), ('p', p);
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
declare customer_id uuid; jo_id uuid; item_id uuid; ok boolean;
begin
  perform pg_temp.act('m');
  insert into customers (name) values ('Delivery Test Customer') returning id into customer_id;
  insert into job_orders (customer_id, status) values (customer_id, 'Ready for Pickup') returning id into jo_id;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo_id, 'Jersey', 10, 500)
  returning id into item_id;

  ok := false;
  begin
    update job_orders set status = 'Completed' where id = jo_id;
  exception when others then ok := true;
  end;
  assert ok, 'an order cannot be completed without delivery records';
  raise notice 'PASS completion cannot bypass delivery tracking';

  perform pg_temp.act('p');
  perform record_job_order_delivery(jo_id, jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', 3)), current_date, 'First batch');
  assert (select status from job_orders where id = jo_id) = 'Partially Delivered',
    'a partial release must set Partially Delivered';
  assert (select stage from job_orders where id = jo_id) = 'Delivery / Release',
    'a release must move the stage to Delivery / Release';
  raise notice 'PASS partial delivery updates status and production stage';

  perform record_job_order_delivery(jo_id, jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', 7)), current_date, 'Final batch');
  assert (select status from job_orders where id = jo_id) = 'Completed',
    'all ordered units delivered must set Completed';
  raise notice 'PASS full delivery completes the order';

  ok := false;
  begin
    perform record_job_order_delivery(jo_id, jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', 1)), current_date, 'Over delivery');
  exception when others then ok := true;
  end;
  assert ok, 'completed orders must not accept further deliveries';
  raise notice 'PASS completed orders reject extra deliveries';
end $$;

reset role;
rollback;
