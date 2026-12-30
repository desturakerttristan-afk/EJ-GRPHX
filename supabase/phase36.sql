-- Store the Team/Organization name for each Job Order.
-- Run in Supabase SQL Editor for existing databases.

alter table public.job_orders
  add column if not exists organization_name text;
