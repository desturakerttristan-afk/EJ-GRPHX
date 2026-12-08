-- Phase 33: allow admins to permanently remove archived product categories.
-- Existing Job Order lines and cost snapshots are kept; recipes for the category are removed.
-- Run after phase32.sql in Supabase SQL Editor.

begin;

grant delete on public.product_categories to authenticated;

drop policy if exists product_categories_delete on public.product_categories;
create policy product_categories_delete on public.product_categories for delete to authenticated
  using (my_role() = 'owner' and can_see_branch(branch_id));

create or replace function public.delete_product_category(p_id uuid) returns void
  language plpgsql security invoker set search_path = public as $$
declare
  target_branch uuid;
  target_name text;
  target_active boolean;
begin
  if coalesce(my_role()::text, '') <> 'owner' then
    raise exception 'Only the admin can delete product categories.';
  end if;

  select branch_id, name, active
  into target_branch, target_name, target_active
  from public.product_categories
  where id = p_id
  for update;

  if not found or target_branch <> my_branch() then
    raise exception 'The product category was not found in your branch.';
  end if;
  if target_active then
    raise exception 'Archive the product category before deleting it.';
  end if;

  delete from public.production_cost_recipes
  where branch_id = target_branch
    and product_category = target_name;

  delete from public.product_categories
  where id = p_id;
end $$;

revoke all on function public.delete_product_category(uuid) from public, anon;
grant execute on function public.delete_product_category(uuid) to authenticated;

commit;
