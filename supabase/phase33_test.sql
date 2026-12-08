-- Phase 33 self-check. Run after phase33.sql; all test data is rolled back.

begin;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;

do $$
declare
  b uuid;
  o uuid := gen_random_uuid();
  item_id uuid;
  active_category_id uuid;
  archived_category_id uuid;
begin
  insert into branches (name) values ('TEST PHASE 33') returning id into b;
  insert into auth.users (id, email) values (o, 'phase33-owner@test.local');
  insert into profiles (id, full_name, role, branch_id)
  values (o, 'Phase 33 Owner', 'owner', b);
  insert into t_ids values ('owner', o);

  insert into inventory_items (branch_id, name, category, unit, unit_cost)
  values (b, 'Phase 33 Test Material', 'TEST', 'pcs', 1)
  returning id into item_id;

  insert into product_categories (branch_id, name, active)
  values (b, 'Phase 33 Active Product', true)
  returning id into active_category_id;
  insert into product_categories (branch_id, name, active)
  values (b, 'Phase 33 Archived Product', false)
  returning id into archived_category_id;
  insert into production_cost_recipes (branch_id, product_category, inventory_item_id, quantity_per_product)
  values (b, 'Phase 33 Archived Product', item_id, 1);

  insert into t_ids values
    ('active_category', active_category_id),
    ('archived_category', archived_category_id);
end $$;

create function pg_temp.act_as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select id from t_ids where name = 'owner'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select id::text from t_ids where name = 'owner'), true);
end $$;
grant execute on function pg_temp.act_as_owner() to authenticated;

set local role authenticated;

do $$
declare
  active_category_id uuid := (select id from t_ids where name = 'active_category');
  archived_category_id uuid := (select id from t_ids where name = 'archived_category');
  active_delete_denied boolean := false;
begin
  perform pg_temp.act_as_owner();

  begin
    perform public.delete_product_category(active_category_id);
  exception when others then
    if sqlerrm <> 'Archive the product category before deleting it.' then
      raise;
    end if;
    active_delete_denied := true;
  end;
  assert active_delete_denied, 'active categories must not be deleted';

  perform public.delete_product_category(archived_category_id);
  assert not exists (
    select 1 from public.product_categories where id = archived_category_id
  ), 'the archived category should be deleted';
  assert not exists (
    select 1 from public.production_cost_recipes
    where product_category = 'Phase 33 Archived Product'
  ), 'the archived category recipes should be deleted';
end $$;

rollback;
