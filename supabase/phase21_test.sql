-- Self-check for phase21.sql. Run in Supabase SQL Editor AFTER phase21.sql.
-- Verifies cashiers can edit Job Orders and other roles retain their access.
-- All test data is rolled back.

begin;

create temp table phase21_test_ids (name text primary key, id uuid);
grant all on phase21_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  owner_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  cashier_id uuid := gen_random_uuid();
  designer_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 21') returning id into branch_id;
  insert into auth.users (id, email) values
    (owner_id, 'phase21-owner@test.local'),
    (manager_id, 'phase21-manager@test.local'),
    (cashier_id, 'phase21-cashier@test.local'),
    (designer_id, 'phase21-designer@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (owner_id, 'Phase 21 Owner', 'owner', branch_id),
    (manager_id, 'Phase 21 Manager', 'manager', branch_id),
    (cashier_id, 'Phase 21 Cashier', 'cashier', branch_id),
    (designer_id, 'Phase 21 Designer', 'designer', branch_id);
  insert into phase21_test_ids values
    ('owner', owner_id),
    ('manager', manager_id),
    ('cashier', cashier_id),
    ('designer', designer_id);
end $$;

create function pg_temp.phase21_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase21_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase21_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase21_act(text) to authenticated;

set local role authenticated;

do $$
declare
  customer_id uuid;
  jo_id uuid;
  item_id uuid;
  denied boolean;
begin
  perform pg_temp.phase21_act('manager');
  insert into customers (name) values ('Phase 21 Test Customer') returning id into customer_id;
  insert into job_orders (customer_id) values (customer_id) returning id into jo_id;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo_id, 'Jersey', 2, 500)
  returning id into item_id;

  perform pg_temp.phase21_act('cashier');
  perform edit_job_order(
    jo_id,
    current_date,
    current_date + 7,
    100,
    '{"Design":"Phase 21 Cashier"}'::jsonb,
    'Edited by cashier',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'description', 'Updated by cashier',
      'quantity', 3,
      'unit_price', 600
    ))
  );
  assert (select quantity from job_order_items where id = item_id) = 3
    and (select unit_price from job_order_items where id = item_id) = 600,
    'cashier can edit product quantities and prices';
  assert (select discount from job_orders where id = jo_id) = 100
    and (select total_amount from job_orders where id = jo_id) = 1700
    and (select production_notes from job_orders where id = jo_id) = 'Edited by cashier'
    and (select assigned_staff ->> 'Design' from job_orders where id = jo_id) = 'Phase 21 Cashier',
    'cashier can edit discount and production details';

  perform pg_temp.phase21_act('owner');
  perform edit_job_order(
    jo_id, current_date, current_date + 7, 100, '{"Design":"Phase 21 Owner"}'::jsonb,
    'Edited by owner',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'description', 'Updated by owner',
      'quantity', 3,
      'unit_price', 600
    ))
  );
  assert (select production_notes from job_orders where id = jo_id) = 'Edited by owner',
    'owner must retain permission to edit Job Orders';

  perform pg_temp.phase21_act('manager');
  perform edit_job_order(
    jo_id, current_date, current_date + 7, 100, '{"Design":"Phase 21 Manager"}'::jsonb,
    'Edited by manager',
    jsonb_build_array(jsonb_build_object(
      'item_id', item_id,
      'product_category', 'Jersey',
      'description', 'Updated by manager',
      'quantity', 3,
      'unit_price', 600
    ))
  );
  assert (select production_notes from job_orders where id = jo_id) = 'Edited by manager',
    'manager must retain permission to edit Job Orders';

  perform pg_temp.phase21_act('designer');
  denied := false;
  begin
    perform edit_job_order(
      jo_id, current_date, null, 0, '{}'::jsonb, null,
      jsonb_build_array(jsonb_build_object(
        'item_id', item_id,
        'product_category', 'Jersey',
        'quantity', 3,
        'unit_price', 600
      ))
    );
  exception when others then
    denied := true;
  end;
  assert denied, 'designer must not be able to edit Job Orders';
  raise notice 'PASS owner, manager, and cashier can edit Job Orders; designer cannot';
end $$;

reset role;
rollback;
