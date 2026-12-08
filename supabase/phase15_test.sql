-- Phase 15 self-check. Run after phase15.sql in Supabase > SQL Editor.
-- Creates temporary users and expenses, then rolls everything back.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare b uuid; o uuid := gen_random_uuid(); m uuid := gen_random_uuid(); c uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST PHASE 15') returning id into b;
  insert into auth.users (id, email) values (o, 'phase15-owner@test.local'), (m, 'phase15-manager@test.local'), (c, 'phase15-cashier@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 15 Owner', 'owner', b), (m, 'Phase 15 Manager', 'manager', b), (c, 'Phase 15 Cashier', 'cashier', b);
  insert into t_ids values ('o', o), ('m', m), ('c', c);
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
declare expense_id uuid; reject_id uuid; ok boolean;
begin
  perform pg_temp.act('m');
  ok := false;
  begin
    insert into expenses (category, description, amount) values ('Rent', 'Manager expense', 800);
  exception when others then ok := true;
  end;
  assert ok, 'manager must not record expenses';
  raise notice 'PASS managers cannot record expenses';

  perform pg_temp.act('o');
  ok := false;
  begin
    insert into expenses (category, description, amount) values ('Rent', 'Owner expense', 800);
  exception when others then ok := true;
  end;
  assert ok, 'owner must not record expenses';
  raise notice 'PASS owners cannot record expenses';

  perform pg_temp.act('c');
  insert into expenses (category, description, amount)
  values ('Rent', 'Cashier expense', 800) returning id into expense_id;
  assert (select status from expenses where id = expense_id) = 'Pending Approval',
    'cashier expense in a sensitive category must await approval';
  raise notice 'PASS cashier can submit an expense for approval';

  perform pg_temp.act('m');
  ok := false;
  begin perform approve_expense(expense_id); exception when others then ok := true; end;
  assert ok, 'manager must not approve expenses';
  raise notice 'PASS managers cannot approve expenses';

  perform pg_temp.act('o');
  perform approve_expense(expense_id);
  assert (select status from expenses where id = expense_id) = 'Approved',
    'owner can approve cashier expenses';
  raise notice 'PASS owner can approve cashier expenses';

  perform pg_temp.act('c');
  insert into expenses (category, description, amount)
  values ('Equipment', 'Second cashier expense', 800) returning id into reject_id;

  perform pg_temp.act('m');
  ok := false;
  begin perform reject_expense(reject_id, 'Not approved'); exception when others then ok := true; end;
  assert ok, 'manager must not reject expenses';
  raise notice 'PASS managers cannot reject expenses';

  perform pg_temp.act('o');
  perform reject_expense(reject_id, 'Not approved');
  assert (select status from expenses where id = reject_id) = 'Rejected',
    'owner can reject cashier expenses';
  raise notice 'PASS owner can reject cashier expenses';
end $$;

reset role;
rollback;
