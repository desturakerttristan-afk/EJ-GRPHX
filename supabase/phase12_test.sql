-- Self-check for phase12.sql branch-scoped Owner access. Safe to run in Supabase SQL Editor.
begin;

do $$
declare
  owner_id uuid;
  assigned_branch uuid;
  other_branch uuid;
begin
  select p.id, p.branch_id into owner_id, assigned_branch
  from profiles as p
  where p.role = 'owner'
  order by p.full_name
  limit 1;
  if not found then raise exception 'Create an Owner profile before running this check.'; end if;

  select b.id into other_branch
  from branches as b
  where b.id <> assigned_branch
  order by b.name
  limit 1;
  if not found then raise exception 'Create a second branch before running this check.'; end if;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if not can_see_branch(assigned_branch) then
    raise exception 'Owner should be able to access the assigned branch.';
  end if;
  if can_see_branch(other_branch) then
    raise exception 'Owner should not be able to access another branch.';
  end if;
end $$;

rollback;
