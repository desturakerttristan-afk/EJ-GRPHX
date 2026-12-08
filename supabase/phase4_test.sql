-- Phase 4 self-check. Run in Supabase SQL Editor AFTER phase4.sql.
-- It inserts temporary test rows and ROLLS BACK.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare b uuid; m uuid := gen_random_uuid(); i uuid;
begin
  insert into branches (name) values ('TEST WHOLE STOCK') returning id into b;
  insert into auth.users (id, email) values (m, 'whole-stock@test.local');
  insert into profiles (id, full_name, role, branch_id) values (m, 'Stock Test', 'manager', b);
  insert into t_ids values ('m', m);

  perform set_config('request.jwt.claims',
    json_build_object('sub', m, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', m::text, true);
end $$;

set local role authenticated;

do $$
declare i uuid;
begin
  insert into inventory_items (name, reorder_level) values ('Whole quantity test', 2.4)
  returning id into i;
  assert (select reorder_level from inventory_items where id = i) = 2,
    'fractional reorder levels must be rounded to whole units';

  insert into inventory_moves (item_id, kind, qty_change, reason)
  values (i, 'Stock In', 3.4, 'Whole quantity test');
  assert (select qty_change from inventory_moves where item_id = i and kind = 'Stock In') = 3,
    'fractional stock-in quantities must be rounded to whole units';
  assert (select stock_qty from inventory_items where id = i) = 3,
    'the stock balance must match the rounded movement';

  insert into inventory_moves (item_id, kind, qty_change, reason)
  values (i, 'Stock Out', -1.4, 'Whole quantity test');
  assert (select stock_qty from inventory_items where id = i) = 2,
    'fractional stock-out quantities must be rounded and update the balance';
  raise notice 'PASS stock counts and movements are whole numbers';
end $$;

reset role;
rollback;
