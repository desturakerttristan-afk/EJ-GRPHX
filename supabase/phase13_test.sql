-- Self-check for phase13.sql. Run in Supabase SQL Editor AFTER phase13.sql.
-- Exercises edits before/after delivery, preserves receipts and delivery item IDs, and rolls back.

begin;

create temp table phase13_test_ids (name text primary key, id uuid);
grant all on phase13_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  owner_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  production_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 13') returning id into branch_id;
  insert into auth.users (id, email) values
    (owner_id, 'phase13-owner@test.local'),
    (manager_id, 'phase13-manager@test.local'),
    (production_id, 'phase13-production@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (owner_id, 'Phase 13 Owner', 'owner', branch_id),
    (manager_id, 'Phase 13 Manager', 'manager', branch_id),
    (production_id, 'Phase 13 Production', 'production', branch_id);
  insert into phase13_test_ids values
    ('owner', owner_id),
    ('manager', manager_id),
    ('production', production_id);
end $$;

create function pg_temp.phase13_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase13_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase13_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase13_act(text) to authenticated;

set local role authenticated;

do $$
declare
  customer_id uuid;
  jo_id uuid;
  item_id uuid;
  ok boolean;
begin
  perform pg_temp.phase13_act('manager');
  insert into customers (name) values ('Phase 13 Test Customer') returning id into customer_id;
  insert into job_orders (customer_id, status)
  values (customer_id, 'Ready for Pickup')
  returning id into jo_id;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo_id, 'Jersey', 10, 500)
  returning id into item_id;
  insert into payments (job_order_id, amount, method) values (jo_id, 1000, 'Cash');

  perform pg_temp.phase13_act('production');
  perform record_job_order_delivery(
    jo_id,
    jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', 3)),
    current_date,
    'First batch'
  );

  perform pg_temp.phase13_act('manager');
  perform edit_job_order(
    jo_id, current_date, null, 0, '{}'::jsonb, 'Updated notes',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'description', 'Updated sizes',
      'quantity', 12,
      'unit_price', 600
    ))
  );

  assert (select count(*) from job_order_items where id = item_id and quantity = 12 and unit_price = 600) = 1,
    'editing a delivered product must preserve its item ID';
  assert (select count(*) from job_order_delivery_items where job_order_item_id = item_id and quantity = 3) = 1,
    'editing must preserve delivery history';
  assert (select status from job_orders where id = jo_id) = 'Partially Delivered',
    'an order with outstanding delivery quantities must remain partially delivered';
  assert (select total_amount from job_orders where id = jo_id) = 7200
    and (select amount_paid from job_orders where id = jo_id) = 1000
    and (select balance from job_orders where id = jo_id) = 6200,
    'editing prices must recalculate the balance without changing payments';
  assert (select count(*) from payments where job_order_id = jo_id and amount = 1000) = 1,
    'editing must preserve recorded payments';
  raise notice 'PASS edits preserve delivery and payment history and recalculate balances';

  ok := false;
  begin
    perform edit_job_order(
      jo_id, current_date, null, 0, '{}'::jsonb, null,
      jsonb_build_array(jsonb_build_object(
        'item_id', item_id,
        'product_category', 'Jersey',
        'quantity', 2,
        'unit_price', 600
      ))
    );
  exception when others then
    ok := true;
  end;
  assert ok, 'an edited item quantity cannot be lower than its delivered quantity';
  raise notice 'PASS delivered quantities cannot be reduced';

  ok := false;
  begin
    perform edit_job_order(
      jo_id, current_date, null, 0, '{}'::jsonb, null,
      jsonb_build_array(jsonb_build_object(
        'item_id', null,
        'product_category', 'Replacement',
        'quantity', 12,
        'unit_price', 600
      ))
    );
  exception when others then
    ok := true;
  end;
  assert ok, 'a delivered product line cannot be removed';
  raise notice 'PASS delivered product lines cannot be removed';

  perform pg_temp.phase13_act('production');
  perform record_job_order_delivery(
    jo_id,
    jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', 9)),
    current_date,
    'Final batch'
  );
  assert (select status from job_orders where id = jo_id) = 'Completed',
    'delivering all remaining units must complete the order';

  perform pg_temp.phase13_act('manager');
  perform edit_job_order(
    jo_id, current_date, null, 0, '{}'::jsonb, null,
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'quantity', 13,
      'unit_price', 600
    ))
  );
  assert (select status from job_orders where id = jo_id) = 'Partially Delivered',
    'adding quantity to a completed order must reopen the undelivered remainder';
  assert (select balance from job_orders where id = jo_id) = 6800,
    'reopening a completed order must preserve paid-to-date and recalculate the balance';
  raise notice 'PASS completed orders reopen when an edited quantity adds undelivered units';

  update job_orders set status = 'Cancelled' where id = jo_id;
  perform edit_job_order(
    jo_id, current_date, null, 0, '{}'::jsonb, 'Corrected after cancellation',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'quantity', 13,
      'unit_price', 600
    ))
  );
  assert (select status from job_orders where id = jo_id) = 'Cancelled',
    'editing a cancelled order must not silently reopen it';
  raise notice 'PASS cancelled orders can be corrected without changing their status';
end $$;

reset role;
rollback;
