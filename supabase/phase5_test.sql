-- Phase 5 self-check. Run in Supabase SQL Editor AFTER phase5.sql.
-- It creates temporary test users and expenses, checks audited edits, and ROLLS BACK.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare b uuid; o uuid := gen_random_uuid(); m uuid := gen_random_uuid(); c uuid := gen_random_uuid();
begin
  insert into branches (name) values ('TEST EXPENSE EDIT') returning id into b;
  insert into auth.users (id, email) values
    (o, 'expense-edit-owner@test.local'),
    (m, 'expense-edit-manager@test.local'),
    (c, 'expense-edit-cashier@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Edit Owner', 'owner', b),
    (m, 'Edit Manager', 'manager', b),
    (c, 'Edit Cashier', 'cashier', b);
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
declare e uuid; ok boolean; old_amount text; reason text;
begin
  perform pg_temp.act('c');
  insert into expenses (category, description, amount)
  values ('Ink & Supplies', 'Original entry', 100)
  returning id into e;

  perform pg_temp.act('m');
  perform edit_expense(e, 'Rent', 'Corrected rent invoice', 6000, 'Bank Transfer',
    'INV-23', current_date, 'Sample Supplier', 'Corrected category and amount');
  assert (select status from expenses where id = e) = 'Pending Approval',
    'a manager correction that meets a sensitive rule must wait for approval';
  assert (select payee from expenses where id = e) = 'Sample Supplier', 'payee is saved';
  assert (select last_edit_reason from expenses where id = e) = 'Corrected category and amount',
    'correction reason is saved';
  raise notice 'PASS manager corrections are audited and re-evaluated for approval';

  perform pg_temp.act('c');
  ok := false;
  begin
    perform edit_expense(e, 'Other', 'Unauthorized', 1, 'Cash', null, current_date, null, 'Test');
  exception when others then ok := true;
  end;
  assert ok, 'cashier cannot edit expenses';
  raise notice 'PASS cashier cannot edit expenses';

  perform pg_temp.act('o');
  perform edit_expense(e, 'Ink & Supplies', 'Owner correction', 100, 'Cash',
    null, current_date, null, 'Owner verified receipt');
  perform void_expense(e, 'Duplicate record');
  ok := false;
  begin
    perform edit_expense(e, 'Other', 'Should stay locked', 1, 'Cash', null, current_date, null, 'Test');
  exception when others then ok := true;
  end;
  assert ok, 'voided expenses cannot be edited';
  select old_data ->> 'amount', new_data ->> 'last_edit_reason'
    into old_amount, reason
    from activity_log
    where table_name = 'expenses' and record_id = e and action = 'UPDATE'
    order by created_at desc
    limit 1;
  assert old_amount is not null and reason = 'Owner verified receipt',
    'activity log must retain before and after values';
  raise notice 'PASS voided expenses are locked and corrections retain before/after history';
end $$;

reset role;
rollback;
