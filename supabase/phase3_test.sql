-- Phase 3 self-check. Run in Supabase > SQL Editor AFTER phase3.sql.
-- It creates temporary test users, checks the rules, and ROLLS BACK, so nothing is kept.
-- Every check prints PASS, or stops with the name of the check that failed.
-- (Written without access to a database; if a line errors on your project, send me the message.)

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare b uuid; o uuid := gen_random_uuid(); m uuid := gen_random_uuid(); c uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST BRANCH') returning id into b;
  insert into auth.users (id, email) values (o, 'o@test.local'), (m, 'm@test.local'), (c, 'c@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'T Owner', 'owner', b), (m, 'T Manager', 'manager', b), (c, 'T Cashier', 'cashier', b);
  insert into t_ids values ('o', o), ('m', m), ('c', c);
end $$;

-- helper to act as a user for the rest of the transaction
create function pg_temp.act(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from t_ids where name = who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select id::text from t_ids where name = who), true);
end $$;
grant execute on function pg_temp.act(text) to authenticated;

-- ===== Expenses =====
set local role authenticated;

do $$
declare e1 expenses; e2 expenses; e3 expenses; e4 expenses; ok boolean;
begin
  perform pg_temp.act('c');

  insert into expenses (category, description, amount) values ('Ink & Supplies', 'Ink refill', 1200) returning * into e1;
  assert e1.status = 'Approved' and not e1.is_sensitive, 'small expense should be approved at once';
  raise notice 'PASS small expense auto-approved';

  insert into expenses (category, description, amount, status) values ('Raw Materials', 'Fabric roll', 6000, 'Approved') returning * into e2;
  assert e2.status = 'Pending Approval' and e2.is_sensitive, 'amount over threshold must wait, even if client says Approved';
  raise notice 'PASS large expense waits for approval';

  insert into expenses (category, description, amount) values ('Rent', 'Shop rent', 800) returning * into e3;
  assert e3.status = 'Pending Approval', 'Rent must wait for approval whatever the amount';
  raise notice 'PASS Rent waits for approval';

  ok := false;
  begin perform approve_expense(e2.id); exception when others then ok := true; end;
  assert ok, 'cashier must not approve';
  raise notice 'PASS cashier cannot approve';

  ok := false;
  begin update expenses set status = 'Approved' where id = e2.id; exception when others then ok := true; end;
  assert ok, 'cashier must not update expenses directly';
  raise notice 'PASS expenses cannot be updated directly';

  perform pg_temp.act('m');
  perform approve_expense(e2.id);
  assert (select status from expenses where id = e2.id) = 'Approved', 'manager approval';
  raise notice 'PASS manager approves cashier expense';

  ok := false;
  begin perform reject_expense(e3.id, '  '); exception when others then ok := true; end;
  assert ok, 'reject needs a reason';
  perform reject_expense(e3.id, 'Already paid last week');
  assert (select status from expenses where id = e3.id) = 'Rejected', 'rejected';
  raise notice 'PASS reject needs a reason and works';

  insert into expenses (category, description, amount) values ('Equipment', 'New heat press', 20000) returning * into e4;
  ok := false;
  begin perform approve_expense(e4.id); exception when others then ok := true; end;
  assert ok, 'manager must not approve own expense';
  raise notice 'PASS manager cannot approve own expense';

  perform pg_temp.act('o');
  perform approve_expense(e4.id);
  assert (select status from expenses where id = e4.id) = 'Approved', 'owner approves';
  raise notice 'PASS owner approves manager expense';

  -- void: owner only, needs a reason, drops out of cash flow
  perform pg_temp.act('m');
  ok := false;
  begin perform void_expense(e4.id, 'Entered twice'); exception when others then ok := true; end;
  assert ok, 'manager must not void';
  perform pg_temp.act('o');
  perform void_expense(e4.id, 'Entered twice');
  assert (select status from expenses where id = e4.id) = 'Voided', 'owner voids';
  raise notice 'PASS only the owner can void an approved expense';
end $$;

-- ===== Other cash-in and cash flow =====
do $$
declare r record; open_bal numeric;
begin
  perform pg_temp.act('c');
  insert into other_cash_in (source, description, amount) values ('Owner Capital', 'Float', 1000);

  select * into r from cash_flow_range(current_date, current_date, null);
  -- approved today: 1200 (ink) + 6000 (fabric); the rejected rent and the voided heat press are not counted
  assert r.other_in = 1000, 'other cash-in total';
  assert r.spent = 7200, 'only approved expenses are deducted, got ' || r.spent;
  raise notice 'PASS cash flow counts other cash-in and approved expenses only';

  open_bal := cash_opening(current_date + 1, null);
  assert open_bal = 1000 - 7200, 'opening balance for tomorrow, got ' || open_bal;
  raise notice 'PASS opening balance carries forward';
end $$;

-- ===== Inventory =====
do $$
declare i uuid; ok boolean;
begin
  perform pg_temp.act('c');
  ok := false;
  begin insert into inventory_items (name) values ('Nope'); exception when others then ok := true; end;
  assert ok, 'cashier must not create stock items';
  raise notice 'PASS cashier cannot create inventory items';

  perform pg_temp.act('m');
  insert into inventory_items (name, unit, stock_qty, reorder_level) values ('Sublimation paper', 'rolls', 99, 3) returning id into i;
  assert (select stock_qty from inventory_items where id = i) = 0, 'new items start at zero';
  raise notice 'PASS new items start at zero stock';

  insert into inventory_moves (item_id, kind, qty_change, reason) values (i, 'Stock In', 10, 'Opening stock');
  insert into inventory_moves (item_id, kind, qty_change, reason) values (i, 'Stock Out', -4, 'Used on JO');
  assert (select stock_qty from inventory_items where id = i) = 6, 'stock = 10 - 4';
  raise notice 'PASS stock in and out update the balance';

  ok := false;
  begin insert into inventory_moves (item_id, kind, qty_change) values (i, 'Stock Out', -7); exception when others then ok := true; end;
  assert ok, 'cannot go below zero';
  raise notice 'PASS cannot remove more than on hand';

  ok := false;
  begin update inventory_items set stock_qty = 500 where id = i; exception when others then ok := true; end;
  assert ok, 'stock cannot be edited directly';
  raise notice 'PASS stock cannot be edited directly';

  ok := false;
  begin insert into inventory_moves (item_id, kind, qty_change) values (i, 'Stock In', -2); exception when others then ok := true; end;
  assert ok, 'Stock In must be positive';
  raise notice 'PASS Stock In must be a positive number';
end $$;

reset role;
rollback;
