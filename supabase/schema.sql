-- EJ GRPHX Orders & Sales System — Phase 1 schema (Supabase / PostgreSQL)
-- Run the whole file once in Supabase > SQL Editor.

create extension if not exists pgcrypto;

-- ---------- Types ----------
create type user_role as enum ('owner','manager','cashier','designer','production','inventory');
create type job_status as enum (
  'Pending','Awaiting Downpayment','Confirmed','Design Preparation','For Approval','Approved',
  'In Production','Quality Control','Ready for Pickup','Partially Delivered','Completed','Cancelled');
create type pay_method as enum ('Cash','GCash','Maya','Bank Transfer','Other');
create type pay_status as enum ('Unpaid','Partial','Paid');
create type customer_category as enum (
  'Walk-in Customer','Regular Customer','Corporate Customer','School / Organization',
  'Sports Team','Government Account','Reseller','Manual');

-- ---------- Sequences ----------
create sequence customer_seq;
create sequence jo_seq;
create sequence receipt_seq;

-- ---------- Tables ----------
create table branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  contact text,
  business_name text not null default '',
  receipt_heading text not null default 'OFFICIAL PAYMENT RECEIPT',
  receipt_logo_url text,
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null,
  role user_role not null default 'cashier',
  position text not null default '',
  departments text[] not null default '{}',
  branch_id uuid not null references branches(id)
);

-- Helper functions (security definer so policies can read profiles without recursion)
create function my_role() returns user_role
  language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;

create function my_branch() returns uuid
  language sql stable security definer set search_path = public as
$$ select branch_id from profiles where id = auth.uid() $$;

create function can_see_branch(b uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(b = my_branch(), false) $$;

create function can_sell() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('owner','manager','cashier'), false) $$;

create table customers (
  id uuid primary key default gen_random_uuid(),
  customer_no text not null unique default ('C-' || lpad(nextval('customer_seq')::text, 5, '0')),
  name text not null,
  organization text,
  contact_number text,
  email text,
  facebook_account text,
  address text,
  category customer_category not null default 'Walk-in Customer',
  registration_date date not null default current_date,
  notes text,
  branch_id uuid not null default my_branch() references branches(id),
  created_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);

create table job_orders (
  id uuid primary key default gen_random_uuid(),
  jo_number text not null unique default
    ('JO-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('jo_seq')::text, 5, '0')),
  order_date date not null default current_date,
  customer_id uuid not null references customers(id),
  organization_name text,
  branch_id uuid not null default my_branch() references branches(id),
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total_amount numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) not null default 0,
  payment_status pay_status not null default 'Unpaid',
  status job_status not null default 'Pending',
  deadline date,
  assigned_staff jsonb not null default '{}'::jsonb,
  production_notes text,
  prepared_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);

create table job_order_items (
  id uuid primary key default gen_random_uuid(),
  job_order_id uuid not null references job_orders(id) on delete cascade,
  product_category text not null,
  description text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(16,6) not null check (unit_price >= 0),
  line_total numeric(12,2) generated always as (quantity * unit_price) stored
);

create table job_order_status_history (
  id uuid primary key default gen_random_uuid(),
  job_order_id uuid not null references job_orders(id) on delete cascade,
  status job_status not null,
  changed_by uuid default auth.uid() references profiles(id),
  changed_at timestamptz not null default now()
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique default ('OR-' || lpad(nextval('receipt_seq')::text, 6, '0')),
  job_order_id uuid not null references job_orders(id),
  branch_id uuid not null default my_branch() references branches(id),
  amount numeric(12,2) not null check (amount > 0),
  method pay_method not null default 'Cash',
  reference text,
  remarks text,
  paid_at timestamptz not null default now(),
  transacted_by uuid default auth.uid() references profiles(id)
);

create table activity_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid(),
  action text not null,
  table_name text not null,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index on customers (branch_id);
create index on job_orders (branch_id, status);
create index on job_orders (customer_id);
create index on payments (job_order_id);
create index on payments (paid_at);

-- ---------- Calculations (never typed by hand) ----------
create function recalc_job_order(jo uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare s numeric(12,2); p numeric(12,2); t numeric(12,2); d numeric(12,2);
begin
  select coalesce(sum(line_total), 0) into s from job_order_items where job_order_id = jo;
  select coalesce(sum(amount), 0) into p from payments where job_order_id = jo;
  select discount into d from job_orders where id = jo;
  t := greatest(s - coalesce(d, 0), 0);
  update job_orders set
    subtotal = s,
    total_amount = t,
    amount_paid = p,
    balance = t - p,
    payment_status = case
      when p <= 0 then 'Unpaid'::pay_status
      when t > 0 and p >= t then 'Paid'::pay_status
      else 'Partial'::pay_status end
  where id = jo;
end $$;

create function trg_items_recalc() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  perform recalc_job_order(coalesce(new.job_order_id, old.job_order_id));
  return null;
end $$;
create trigger items_recalc after insert or update or delete on job_order_items
  for each row execute function trg_items_recalc();

create function trg_payments_recalc() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  perform recalc_job_order(new.job_order_id);
  return null;
end $$;
create trigger payments_recalc after insert on payments
  for each row execute function trg_payments_recalc();

create function trg_discount_recalc() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  perform recalc_job_order(new.id);
  return null;
end $$;
create trigger discount_recalc after update of discount on job_orders
  for each row execute function trg_discount_recalc();

-- ---------- Status timeline ----------
create function trg_status_history() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into job_order_status_history (job_order_id, status) values (new.id, new.status);
  end if;
  return null;
end $$;
create trigger status_history after insert or update of status on job_orders
  for each row execute function trg_status_history();

-- ---------- Activity log ----------
create function trg_activity() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  insert into activity_log (action, table_name, record_id, old_data, new_data)
  values (
    tg_op, tg_table_name,
    coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id')::uuid,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
create trigger activity_customers after insert or update or delete on customers
  for each row execute function trg_activity();
create trigger activity_job_orders after insert or update or delete on job_orders
  for each row execute function trg_activity();
create trigger activity_payments after insert or update or delete on payments
  for each row execute function trg_activity();

-- ---------- Row level security ----------
alter table branches enable row level security;
alter table profiles enable row level security;
alter table customers enable row level security;
alter table job_orders enable row level security;
alter table job_order_items enable row level security;
alter table job_order_status_history enable row level security;
alter table payments enable row level security;
alter table activity_log enable row level security;

create policy branches_read on branches for select to authenticated using (true);
create policy branches_owner on branches for all to authenticated
  using (my_role() = 'owner') with check (my_role() = 'owner');

-- Names are readable by any signed-in user (needed for "Prepared by" / timeline); changes are owner-only.
create policy profiles_read on profiles for select to authenticated using (true);
create policy profiles_owner on profiles for all to authenticated
  using (my_role() = 'owner') with check (my_role() = 'owner');

create policy customers_read on customers for select to authenticated using (can_see_branch(branch_id));
create policy customers_insert on customers for insert to authenticated
  with check (can_sell() and can_see_branch(branch_id));
create policy customers_update on customers for update to authenticated
  using (can_sell() and can_see_branch(branch_id)) with check (can_sell() and can_see_branch(branch_id));

create policy jo_read on job_orders for select to authenticated using (can_see_branch(branch_id));
create policy jo_insert on job_orders for insert to authenticated
  with check (my_role() in ('owner', 'manager') and can_see_branch(branch_id)
    and exists (select 1 from customers c where c.id = customer_id));
create policy jo_update on job_orders for update to authenticated
  using (can_sell() and can_see_branch(branch_id)) with check (can_sell() and can_see_branch(branch_id));

create policy items_read on job_order_items for select to authenticated
  using (exists (select 1 from job_orders j where j.id = job_order_id));
create policy items_write on job_order_items for all to authenticated
  using (my_role() in ('owner', 'manager') and exists (select 1 from job_orders j where j.id = job_order_id))
  with check (my_role() in ('owner', 'manager') and exists (select 1 from job_orders j where j.id = job_order_id));

create policy history_read on job_order_status_history for select to authenticated
  using (exists (select 1 from job_orders j where j.id = job_order_id));

-- Payments can be recorded and read, never edited or deleted (correct mistakes with a new entry).
create policy payments_read on payments for select to authenticated using (can_see_branch(branch_id));
create policy payments_insert on payments for insert to authenticated
  with check (can_sell() and can_see_branch(branch_id));

create policy activity_owner on activity_log for select to authenticated using (my_role() = 'owner');

-- Grants
grant usage on all sequences in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke update, delete on payments from authenticated;
revoke insert, update, delete on activity_log, job_order_status_history from authenticated;
