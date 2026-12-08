-- Phase 27: safely rename product categories and keep their material recipes linked.
-- Run after phase26.sql in Supabase SQL Editor.

create or replace function public.rename_product_category(p_id uuid, p_name text) returns void
  language plpgsql security invoker set search_path = public as $$
declare
  target_branch uuid;
  old_name text;
  clean_name text := btrim(p_name);
begin
  if coalesce(my_role()::text, '') <> 'owner' then
    raise exception 'Only the owner can rename product categories.';
  end if;
  if clean_name is null or char_length(clean_name) not between 1 and 100 then
    raise exception 'Product names must contain 1 to 100 characters.';
  end if;

  select branch_id, name into target_branch, old_name
  from public.product_categories
  where id = p_id
  for update;
  if not found or target_branch <> my_branch() then
    raise exception 'The product category was not found in your branch.';
  end if;
  if old_name = clean_name then return; end if;

  update public.production_cost_recipes
  set product_category = clean_name,
      updated_at = now()
  where branch_id = target_branch
    and product_category = old_name;

  update public.product_categories
  set name = clean_name
  where id = p_id;
exception
  when unique_violation then
    raise exception 'A product category with that name already exists, or its recipes would duplicate another recipe.'
      using errcode = '23505';
end $$;

revoke all on function public.rename_product_category(uuid, text) from public;
grant execute on function public.rename_product_category(uuid, text) to authenticated;
