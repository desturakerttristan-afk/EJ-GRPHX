-- Phase 26 self-check. Run after phase26.sql; all test data is rolled back.
begin;

do $$
declare
  test_branch_id uuid;
  seeded_count integer;
  duplicate_rejected boolean := false;
begin
  insert into public.branches (name)
  values ('phase26-test-' || gen_random_uuid()::text)
  returning id into test_branch_id;

  select count(*) into seeded_count
  from public.product_categories
  where branch_id = test_branch_id and active;
  if seeded_count <> 8 then
    raise exception 'Expected 8 default active product categories, got %', seeded_count;
  end if;

  begin
    insert into public.product_categories (branch_id, name)
    values (test_branch_id, 'other');
  exception when unique_violation then
    duplicate_rejected := true;
  end;
  if not duplicate_rejected then
    raise exception 'Expected product names to be unique without case sensitivity';
  end if;

  update public.product_categories
  set active = false
  where branch_id = test_branch_id and name = 'Other';
  if not exists (
    select 1 from public.product_categories
    where branch_id = test_branch_id and name = 'Other' and not active
  ) then
    raise exception 'Expected a product category to be archivable without deletion';
  end if;
end $$;

rollback;
