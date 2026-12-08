-- Self-check for phase17.sql. Run in Supabase SQL Editor AFTER phase17.sql.
-- Verifies cashiers cannot edit Job Orders while managers can; rolls back all test data.

begin;

create temp table phase17_test_ids (name text primary key, id uuid);
grant all on phase17_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  cashier_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 17') returning id into branch_id;
  insert into auth.users (id, email) values
    (cashier_id, 'phase17-cashier@test.local'),
    (manager_id, 'phase17-manager@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (cashier_id, 'Phase 17 Cashier', 'cashier', branch_id),
    (manager_id, 'Phase 17 Manager', 'manager', branch_id);
  insert into phase17_test_ids values
    ('cashier', cashier_id),
    ('manager', manager_id);
end $$;

create function pg_temp.phase17_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase17_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase17_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase17_act(text) to authenticated;

set local role authenticated;

do $$
declare
  customer_id uuid;
  jo_id uuid;
  item_id uuid;
  denied boolean := false;
begin
  perform pg_temp.phase17_act('manager');
  insert into customers (name) values ('Phase 17 Test Customer') returning id into customer_id;
  insert into job_orders (customer_id) values (customer_id) returning id into jo_id;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo_id, 'Jersey', 2, 500)
  returning id into item_id;

  perform pg_temp.phase17_act('cashier');
  begin
    perform edit_job_order(
      jo_id, current_date, null, 0, '{}'::jsonb, 'Cashier edit',
      jsonb_build_array(jsonb_build_object(
        'item_id', item_id,
        'product_category', 'Jersey',
        'quantity', 2,
        'unit_price', 500
      ))
    );
  exception when others then
    denied := sqlerrm = 'Only owners or managers can edit Job Orders.';
  end;
  assert denied, 'cashier must be denied Job Order edits';
  assert (select production_notes from job_orders where id = jo_id) is null,
    'cashier edit attempt must not change the Job Order';
  raise notice 'PASS cashiers cannot edit Job Orders';

  denied := false;
  begin
    perform edit_job_order_internal(
      jo_id, current_date, null, 0, '{}'::jsonb, 'Direct internal edit',
      jsonb_build_array(jsonb_build_object(
        'item_id', item_id,
        'product_category', 'Jersey',
        'quantity', 2,
        'unit_price', 500
      ))
    );
  exception when others then
    denied := true;
  end;
  assert denied, 'cashier must not be able to call the internal edit function';

  perform pg_temp.phase17_act('manager');
  perform edit_job_order(
    jo_id, current_date, null, 0, '{}'::jsonb, 'Manager edit',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'quantity', 2,
      'unit_price', 500
    ))
  );
  assert (select production_notes from job_orders where id = jo_id) = 'Manager edit',
    'manager should still be able to edit Job Orders';
  raise notice 'PASS managers retain Job Order edit access';
end $$;

reset role;
rollback;
