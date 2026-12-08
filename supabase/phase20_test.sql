-- Self-check for phase20.sql. Run in Supabase SQL Editor AFTER phase20.sql.
-- Verifies owners, managers, and cashiers can create Job Orders and items,
-- while other roles cannot. All test data is rolled back.

begin;

create temp table phase20_test_ids (name text primary key, id uuid);
grant all on phase20_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  owner_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  cashier_id uuid := gen_random_uuid();
  designer_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 20') returning id into branch_id;
  insert into auth.users (id, email) values
    (owner_id, 'phase20-owner@test.local'),
    (manager_id, 'phase20-manager@test.local'),
    (cashier_id, 'phase20-cashier@test.local'),
    (designer_id, 'phase20-designer@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (owner_id, 'Phase 20 Owner', 'owner', branch_id),
    (manager_id, 'Phase 20 Manager', 'manager', branch_id),
    (cashier_id, 'Phase 20 Cashier', 'cashier', branch_id),
    (designer_id, 'Phase 20 Designer', 'designer', branch_id);
  insert into phase20_test_ids values
    ('owner', owner_id),
    ('manager', manager_id),
    ('cashier', cashier_id),
    ('designer', designer_id);
end $$;

create function pg_temp.phase20_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase20_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase20_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase20_act(text) to authenticated;

set local role authenticated;

do $$
declare
  customer_id uuid;
  jo_id uuid;
  manager_jo_id uuid;
  manager_item_id uuid;
  item_id uuid;
  denied boolean;
  role_name text;
begin
  perform pg_temp.phase20_act('manager');
  insert into customers (name) values ('Phase 20 Test Customer') returning id into customer_id;

  foreach role_name in array array['owner', 'manager', 'cashier'] loop
    perform pg_temp.phase20_act(role_name);
    insert into job_orders (customer_id) values (customer_id) returning id into jo_id;
    insert into job_order_items (job_order_id, product_category, quantity, unit_price)
    values (jo_id, 'Jersey', 2, 500)
    returning id into item_id;
    if role_name = 'manager' then
      manager_jo_id := jo_id;
      manager_item_id := item_id;
    end if;
  end loop;

  perform pg_temp.phase20_act('cashier');
  denied := false;
  begin
    insert into job_order_items (job_order_id, product_category, quantity, unit_price)
    values (manager_jo_id, 'Additional item', 1, 100);
  exception when others then
    denied := true;
  end;
  assert denied, 'cashier must not add items to an order created by someone else';

  update job_order_items set quantity = quantity + 1 where id = manager_item_id;
  assert (select quantity from job_order_items where id = manager_item_id) = 2,
    'cashier must not edit existing Job Order items';

  perform pg_temp.phase20_act('designer');
  denied := false;
  begin
    insert into job_orders (customer_id) values (customer_id) returning id into jo_id;
  exception when others then
    denied := true;
  end;
  assert denied, 'designer must not be able to create a Job Order';

  denied := false;
  begin
    insert into job_order_items (job_order_id, product_category, quantity, unit_price)
    values (jo_id, 'Additional item', 1, 100);
  exception when others then
    denied := true;
  end;
  assert denied, 'designer must not be able to add Job Order items';
  raise notice 'PASS owner, manager, and cashier can create Job Orders and items; designer cannot';
end $$;

reset role;
rollback;
