-- Add Facebook account details to customers.
-- Run in Supabase SQL Editor for existing databases.

alter table public.customers
  add column if not exists facebook_account text;
