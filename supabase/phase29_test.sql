-- Phase 29 self-check. Run after phase29.sql in Supabase SQL Editor.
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
  insert into branches (name) values ('TEST PHASE 29') returning id into b;
  insert into auth.users (id, email) values
    (o, 'phase29-owner@test.local'),
    (m, 'phase29-manager@test.local'),
    (d, 'phase29-designer@test.local'),
    (p, 'phase29-production@test.local');
  insert into profiles (id, full_name, role, branch_id) values
    (o, 'Phase 29 Owner', 'owner', b),
    (m, 'Phase 29 Manager', 'manager', b),
    (d, 'Phase 29 Designer', 'designer', b),
    (p, 'Phase 29 Production', 'production', b);
  insert into t_ids values ('owner', o), ('manager', m), ('designer', d), ('production', p);

  insert into customers (name, branch_id, created_by)
  values ('Phase 29 Test Customer', b, o) returning id into customer_id;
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
  denied boolean;
begin
  perform pg_temp.act('designer');
  perform set_stage(jo_id, 'Manager Approval');
  perform pg_temp.act('manager');
  assert can_approve_production_stage('Manager Approval'),
    'manager must approve the Manager Approval stage';
  perform set_stage(jo_id, 'Printing Preparation');

  assert not can_approve_production_stage('Printing Preparation'),
    'manager must not approve production stages after manager approval';
  denied := false;
  begin
    perform set_stage(jo_id, 'Printing');
  exception when others then
    denied := true;
  end;
  assert denied, 'manager must not advance a job from Printing Preparation';

  perform pg_temp.act('owner');
  assert not can_approve_production_stage('Printing Preparation'),
    'owner must not override production-stage approvals';
  assert can_approve_production_stage('Completed'),
    'owner must be able to advance completed jobs to delivery';

  perform pg_temp.act('production');
  assert can_approve_production_stage('Printing Preparation'),
    'production staff must approve production stages';
  assert not can_approve_production_stage('Completed'),
    'production staff must not advance completed jobs to delivery';
  perform set_stage(jo_id, 'Printing');
  assert (select stage from job_orders where id = jo_id) = 'Printing',
    'production staff can advance the job to Printing';
  raise notice 'PASS production-stage approvals are production-only after manager approval';
end $$;

reset role;
rollback;
