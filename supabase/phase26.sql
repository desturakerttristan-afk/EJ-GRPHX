-- Phase 26: owner-managed product categories for Job Orders and material recipes.
-- Run after phase25.sql in Supabase SQL Editor.

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index product_categories_branch_name_uidx
  on public.product_categories (branch_id, lower(name));
create index product_categories_branch_active_name_idx
  on public.product_categories (branch_id, active, name);

alter table public.product_categories enable row level security;

create policy product_categories_read on public.product_categories for select to authenticated
  using (can_see_branch(branch_id));
create policy product_categories_insert on public.product_categories for insert to authenticated
  with check (my_role() = 'owner' and can_see_branch(branch_id));
create policy product_categories_update on public.product_categories for update to authenticated
  using (my_role() = 'owner' and can_see_branch(branch_id))
  with check (my_role() = 'owner' and can_see_branch(branch_id));

grant select, insert, update on public.product_categories to authenticated;

create function public.seed_default_product_categories_for_branch() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_categories (branch_id, name) values
    (new.id, 'Basketball Jersey'),
    (new.id, 'Volleyball Jersey'),
    (new.id, 'Polo Shirt'),
    (new.id, 'T-Shirt'),
    (new.id, 'Shorts'),
    (new.id, 'Jacket / Warmer'),
    (new.id, 'Cap / Accessories'),
    (new.id, 'Other');
  return new;
end $$;

create trigger seed_default_product_categories_after_branch_insert
  after insert on public.branches
  for each row execute function public.seed_default_product_categories_for_branch();

insert into public.product_categories (branch_id, name)
select b.id, defaults.name
from public.branches b
cross join (values
  ('Basketball Jersey'),
  ('Volleyball Jersey'),
  ('Polo Shirt'),
  ('T-Shirt'),
  ('Shorts'),
  ('Jacket / Warmer'),
  ('Cap / Accessories'),
  ('Other')
) as defaults(name)
on conflict do nothing;
