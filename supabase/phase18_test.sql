-- Self-check for phase18.sql. Run in Supabase SQL Editor AFTER phase18.sql.
-- Verifies cashiers cannot create Job Orders or items, but can still record payments.

begin;

create temp table phase18_test_ids (name text primary key, id uuid);
grant all on phase18_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  cashier_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 18') returning id into branch_id;
  insert into auth.users (id, email) values
    (cashier_id, 'phase18-cashier@test.local'),
    (manager_id, 'phase18-manager@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (cashier_id, 'Phase 18 Cashier', 'cashier', branch_id),
    (manager_id, 'Phase 18 Manager', 'manager', branch_id);
  insert into phase18_test_ids values
    ('cashier', cashier_id),
    ('manager', manager_id);
end $$;

create function pg_temp.phase18_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase18_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase18_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase18_act(text) to authenticated;

set local role authenticated;

do $$
declare
  customer_id uuid;
  jo_id uuid;
  item_id uuid;
  denied boolean;
begin
  perform pg_temp.phase18_act('manager');
  insert into customers (name) values ('Phase 18 Test Customer') returning id into customer_id;
  insert into job_orders (customer_id) values (customer_id) returning id into jo_id;
  insert into job_order_items (job_order_id, product_category, quantity, unit_price)
  values (jo_id, 'Jersey', 2, 500)
  returning id into item_id;

  perform pg_temp.phase18_act('cashier');
  denied := false;
  begin
    insert into job_orders (customer_id) values (customer_id);
  exception when others then
    denied := true;
  end;
  assert denied, 'cashier must not be able to create a Job Order';

  denied := false;
  begin
    insert into job_order_items (job_order_id, product_category, quantity, unit_price)
    values (jo_id, 'Additional item', 1, 100);
  exception when others then
    denied := true;
  end;
  assert denied, 'cashier must not be able to add Job Order items';
  assert (select count(*) from job_order_items where job_order_id = jo_id) = 1,
    'cashier item insertion attempt must not change the Job Order';
  raise notice 'PASS cashiers cannot create Job Orders or add items';

  insert into payments (job_order_id, amount, method) values (jo_id, 100, 'Cash');
  assert (select count(*) from payments where job_order_id = jo_id and amount = 100) = 1,
    'cashier should still be able to record payments';
  raise notice 'PASS cashiers can still record payments';
end $$;

reset role;
rollback;
