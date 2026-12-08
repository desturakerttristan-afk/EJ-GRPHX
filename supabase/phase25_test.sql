-- Phase 25 self-check. Run after phase25.sql in Supabase SQL Editor.
-- Creates temporary test data and rolls everything back.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;
create temp table t_orders (name text primary key, id uuid);
grant all on t_orders to authenticated;

do $$
declare
  b uuid;
  o uuid := gen_random_uuid();
  m uuid := gen_random_uuid();
  d uuid := gen_random_uuid();
  p uuid := gen_random_uuid();
  customer_id uuid;
  jo uuid;
begin
  insert into branches (name) values ('TEST PHASE 25') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase25-owner@test.local'),
    (m, 'phase25-manager@test.local'),
    (d, 'phase25-designer@test.local'),
    (p, 'phase25-production@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 25 Owner', 'owner', b),
    (m, 'Phase 25 Manager', 'manager', b),
    (d, 'Phase 25 Designer', 'designer', b),
    (p, 'Phase 25 Production', 'production', b);
  insert into t_ids values ('owner', o), ('manager', m), ('designer', d), ('production', p);

  insert into customers (name, branch_id, created_by)
  values ('Phase 25 Test Customer', b, o) returning id into customer_id;
  insert into job_orders (customer_id, branch_id, status, stage)
  values (customer_id, b, 'Design Preparation', 'Design') returning id into jo;
  insert into t_orders values ('approval', jo);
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
declare
  jo_id uuid := (select id from t_orders where name = 'approval');
  ok boolean;
begin
  perform pg_temp.act('designer');
  perform set_stage(jo_id, 'Manager Approval');
  assert (select stage from job_orders where id = jo_id) = 'Manager Approval',
    'design approval must move the job to Manager Approval';
  assert (select status from job_orders where id = jo_id) = 'For Approval',
    'Manager Approval must set the order status to For Approval';

  perform pg_temp.act('owner');
  assert not can_approve_production_stage('Manager Approval'),
    'owner must not approve the manager-only stage';
  ok := false;
  begin perform set_stage(jo_id, 'Printing Preparation'); exception when others then ok := true; end;
  assert ok, 'owner must not advance a job from Manager Approval';

  perform pg_temp.act('production');
  assert not can_approve_production_stage('Manager Approval'),
    'production staff must not approve the manager-only stage';

  perform pg_temp.act('manager');
  assert can_approve_production_stage('Manager Approval'),
    'manager must be allowed to approve the manager-only stage';
  ok := false;
  begin perform set_stage(jo_id, 'Printing'); exception when others then ok := true; end;
  assert ok, 'manager approval must not skip Printing Preparation';
  perform set_stage(jo_id, 'Printing Preparation');
  assert (select stage from job_orders where id = jo_id) = 'Printing Preparation',
    'manager approval must advance to Printing Preparation';
  raise notice 'PASS manager-only approval and production stage order';
end $$;

reset role;
rollback;
