-- Separate staff position and department assignments.
-- Run in Supabase SQL Editor before using the updated staff account form.

alter table public.profiles
  add column if not exists position text not null default '',
  add column if not exists departments text[] not null default '{}';

update public.profiles
set position = coalesce(nullif(position, ''), case role
  when 'owner' then 'Admin'
  when 'manager' then 'Manager'
  when 'cashier' then 'Cashier'
  when 'designer' then 'Designer'
  when 'production' then 'Production'
  when 'inventory' then 'Inventory'
end),
departments = case
  when cardinality(departments) > 0 then departments
  when role = 'owner' then array['Admin Department']::text[]
  when role = 'designer' then array['Graphic Design Department']::text[]
  when role = 'production' then array['Sewing & Production Department']::text[]
  when role = 'inventory' then array['Packaging and Delivery Department']::text[]
  else array['Sales & Customer Service']::text[]
end;
