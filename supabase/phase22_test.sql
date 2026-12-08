-- Self-check for phase22.sql. Run in Supabase SQL Editor AFTER phase22.sql.
-- Verifies exact low-stock counting and branch isolation. All test data is rolled back.

begin;

create temp table phase22_test_ids (name text primary key, id uuid);
grant all on phase22_test_ids to authenticated;

do $$
declare
  branch_id uuid;
  other_branch_id uuid;
  manager_id uuid := gen_random_uuid();
  other_manager_id uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 22') returning id into branch_id;
  insert into branches (name) values ('TEST PHASE 22 OTHER') returning id into other_branch_id;
  insert into auth.users (id, email) values
    (manager_id, 'phase22-manager@test.local'),
    (other_manager_id, 'phase22-other-manager@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (manager_id, 'Phase 22 Manager', 'manager', branch_id),
    (other_manager_id, 'Phase 22 Other Manager', 'manager', other_branch_id);
  insert into phase22_test_ids values ('manager', manager_id), ('other_manager', other_manager_id);
end $$;

create function pg_temp.phase22_act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from phase22_test_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub',
    (select id::text from phase22_test_ids where name = who), true);
end $$;
grant execute on function pg_temp.phase22_act(text) to authenticated;

set local role authenticated;

do $$
declare
  item_id uuid;
begin
  perform pg_temp.phase22_act('manager');
  insert into inventory_items (name, reorder_level) values ('Low stock', 5) returning id into item_id;
  insert into inventory_moves (item_id, kind, qty_change, reason) values (item_id, 'Stock In', 3, 'test');
  insert into inventory_items (name, reorder_level) values ('Sufficient stock', 5) returning id into item_id;
  insert into inventory_moves (item_id, kind, qty_change, reason) values (item_id, 'Stock In', 8, 'test');
  insert into inventory_items (name, reorder_level) values ('No stock', 5);
  insert into inventory_items (name, reorder_level) values ('No reorder threshold', 0) returning id into item_id;
  insert into inventory_moves (item_id, kind, qty_change, reason) values (item_id, 'Stock In', 3, 'test');
  assert public.low_stock_count() = 1, 'only active items with positive stock at or below reorder level count';

  perform pg_temp.phase22_act('other_manager');
  assert public.low_stock_count() = 0, 'low-stock count must be scoped to the signed-in branch';
  raise notice 'PASS exact low-stock count and branch isolation';
end $$;

reset role;
rollback;
