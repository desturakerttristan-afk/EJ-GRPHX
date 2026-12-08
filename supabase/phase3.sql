-- EJ GRPHX Orders & Sales System — Phase 3 (Expenses, Cash Flow, Inventory)
-- Run AFTER schema.sql and phase2.sql, once, in Supabase > SQL Editor.

-- ---------- Types ----------
create type expense_category as enum (
  'Raw Materials','Ink & Supplies','Salaries','Rent','Utilities',
  'Equipment','Maintenance','Transportation','Marketing','Other');
create type expense_status as enum ('Pending Approval','Approved','Rejected','Voided');
create type stock_kind as enum ('Stock In','Stock Out','Adjustment');

create sequence expense_seq;

create function can_stock() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('owner','manager','inventory'), false) $$;

-- ---------- Sensitive-expense rule (one row, owner can change it) ----------
-- DEFAULT RULE: an expense needs approval if its amount is 5,000 or more,
-- OR its category is Salaries, Rent or Equipment.
create table expense_rules (
  id boolean primary key default true check (id),
  sensitive_amount numeric(12,2) not null default 5000 check (sensitive_amount >= 0),
  sensitive_categories expense_category[] not null
    default array['Salaries','Rent','Equipment']::expense_category[]
);
insert into expense_rules default values;

create function expense_is_sensitive(cat expense_category, amt numeric) returns boolean
  language sql stable security definer set search_path = public as
$$ select amt >= r.sensitive_amount or cat = any (r.sensitive_categories) from expense_rules r $$;

-- ---------- Expenses ----------
create table expenses (
  id uuid primary key default gen_random_uuid(),
  expense_no text not null unique default ('EX-' || lpad(nextval('expense_seq')::text, 6, '0')),
  branch_id uuid not null default my_branch() references branches(id),
  expense_date date not null default current_date,
  category expense_category not null,
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  method pay_method not null default 'Cash',
  reference text,
  is_sensitive boolean not null default false,
  status expense_status not null default 'Pending Approval',
  submitted_by uuid default auth.uid() references profiles(id),
  approved_by uuid references profiles(id),
  decided_at timestamptz,
  reject_reason text,
  created_at timestamptz not null default now()
);
create index on expenses (branch_id, expense_date);
create index on expenses (status);

-- The database, not the screen, decides what needs approval.
create function trg_expense_before_insert() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.submitted_by := auth.uid();
  new.is_sensitive := expense_is_sensitive(new.category, new.amount);
  if new.is_sensitive and my_role() <> 'owner' then
    new.status := 'Pending Approval';
    new.approved_by := null;
    new.decided_at := null;
  else
    -- Normal expenses, and the owner's own entries, are approved straight away.
    new.status := 'Approved';
    new.approved_by := auth.uid();
    new.decided_at := now();
  end if;
  new.reject_reason := null;
  return new;
end $$;
create trigger expense_before_insert before insert on expenses
  for each row execute function trg_expense_before_insert();

-- Approval goes through these two functions only (expenses cannot be updated directly).
create function approve_expense(exp uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare e expenses%rowtype;
begin
  if not can_manage() then raise exception 'Only the owner or a manager can approve expenses.'; end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  if e.submitted_by = auth.uid() and my_role() <> 'owner' then
    raise exception 'You cannot approve your own expense. Ask the owner or another manager.';
  end if;
  update expenses set status = 'Approved', approved_by = auth.uid(), decided_at = now() where id = exp;
end $$;

create function reject_expense(exp uuid, reason text) returns void
  language plpgsql security definer set search_path = public as $$
declare e expenses%rowtype;
begin
  if not can_manage() then raise exception 'Only the owner or a manager can reject expenses.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Pending Approval' then raise exception 'This expense is already %.', e.status; end if;
  update expenses set status = 'Rejected', approved_by = auth.uid(), decided_at = now(), reject_reason = trim(reason)
  where id = exp;
end $$;

-- Owner only: cancel an expense that was approved by mistake. It stays on record as Voided
-- and stops counting in cash flow.
create function void_expense(exp uuid, reason text) returns void
  language plpgsql security definer set search_path = public as $$
declare e expenses%rowtype;
begin
  if my_role() <> 'owner' then raise exception 'Only the owner can void an expense.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for voiding.'; end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Approved' then raise exception 'Only approved expenses can be voided (this one is %).', e.status; end if;
  update expenses set status = 'Voided', decided_at = now(), reject_reason = trim(reason) where id = exp;
end $$;

-- ---------- Other cash-in (money received that is not a Job Order payment) ----------
create table other_cash_in (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default my_branch() references branches(id),
  received_on date not null default current_date,
  source text not null default 'Other',
  description text,
  amount numeric(12,2) not null check (amount > 0),
  method pay_method not null default 'Cash',
  reference text,
  recorded_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);
create index on other_cash_in (branch_id, received_on);

-- ---------- Cash flow (security invoker: row level security still applies) ----------
-- b = null means every branch the caller may see (all of them for the owner).
-- Opening balance = all collections + other cash-in - approved expenses before day d.
create function cash_opening(d date, b uuid default null) returns numeric
  language sql stable as $$
  select
    coalesce((select sum(amount) from payments
              where (paid_at at time zone 'Asia/Manila')::date < d and (b is null or branch_id = b)), 0)
  + coalesce((select sum(amount) from other_cash_in
              where received_on < d and (b is null or branch_id = b)), 0)
  - coalesce((select sum(amount) from expenses
              where status = 'Approved' and expense_date < d and (b is null or branch_id = b)), 0)
$$;

create function cash_flow_range(d_from date, d_to date, b uuid default null)
returns table (day date, collections numeric, other_in numeric, spent numeric)
  language sql stable as $$
  select g::date,
    coalesce((select sum(amount) from payments
              where (paid_at at time zone 'Asia/Manila')::date = g::date and (b is null or branch_id = b)), 0),
    coalesce((select sum(amount) from other_cash_in
              where received_on = g::date and (b is null or branch_id = b)), 0),
    coalesce((select sum(amount) from expenses
              where status = 'Approved' and expense_date = g::date and (b is null or branch_id = b)), 0)
  from generate_series(d_from, d_to, interval '1 day') g
  order by 1
$$;

-- ---------- Inventory ----------
create table inventory_items (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default my_branch() references branches(id),
  name text not null,
  category text not null default 'Other',
  unit text not null default 'pcs',
  stock_qty numeric(12,2) not null default 0 check (stock_qty >= 0),
  reorder_level numeric(12,2) not null default 0 check (reorder_level >= 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (branch_id, name)
);

create table inventory_moves (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references inventory_items(id),
  branch_id uuid not null references branches(id),
  kind stock_kind not null,
  qty_change numeric(12,2) not null check (qty_change <> 0),
  reason text,
  job_order_id uuid references job_orders(id),
  moved_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  check ((kind = 'Stock In' and qty_change > 0) or (kind = 'Stock Out' and qty_change < 0) or kind = 'Adjustment')
);
create index on inventory_moves (item_id, created_at);

-- Stock can only change through a movement. New items always start at zero
-- (record opening stock as a Stock In), so the balance always equals the history.
create function trg_item_before_insert() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.stock_qty := 0;
  return new;
end $$;
create trigger item_before_insert before insert on inventory_items
  for each row execute function trg_item_before_insert();

create function trg_move_before_insert() returns trigger
  language plpgsql security definer set search_path = public as $$
declare it inventory_items%rowtype;
begin
  select * into it from inventory_items where id = new.item_id for update;
  if not found or not can_see_branch(it.branch_id) then raise exception 'Item not found.'; end if;
  if it.stock_qty + new.qty_change < 0 then
    raise exception 'Not enough stock of %: % % on hand.', it.name, it.stock_qty, it.unit;
  end if;
  new.branch_id := it.branch_id;
  new.moved_by := auth.uid();
  update inventory_items set stock_qty = stock_qty + new.qty_change where id = it.id;
  return new;
end $$;
create trigger move_before_insert before insert on inventory_moves
  for each row execute function trg_move_before_insert();

-- ---------- Activity log ----------
create trigger activity_expenses after insert or update or delete on expenses
  for each row execute function trg_activity();
create trigger activity_other_cash_in after insert or update or delete on other_cash_in
  for each row execute function trg_activity();
create trigger activity_inventory_items after insert or update or delete on inventory_items
  for each row execute function trg_activity();
create trigger activity_inventory_moves after insert or update or delete on inventory_moves
  for each row execute function trg_activity();

-- ---------- Row level security ----------
alter table expense_rules enable row level security;
alter table expenses enable row level security;
alter table other_cash_in enable row level security;
alter table inventory_items enable row level security;
alter table inventory_moves enable row level security;

create policy rules_read on expense_rules for select to authenticated using (true);
create policy rules_owner on expense_rules for update to authenticated
  using (my_role() = 'owner') with check (my_role() = 'owner');

-- Money screens are for owner, manager and cashier only.
create policy expenses_read on expenses for select to authenticated
  using (can_sell() and can_see_branch(branch_id));
create policy expenses_insert on expenses for insert to authenticated
  with check (can_sell() and can_see_branch(branch_id));

create policy cashin_read on other_cash_in for select to authenticated
  using (can_sell() and can_see_branch(branch_id));
create policy cashin_insert on other_cash_in for insert to authenticated
  with check (can_sell() and can_see_branch(branch_id));

-- Everyone in the branch can see stock levels; owner, manager and inventory staff change them.
create policy items_read2 on inventory_items for select to authenticated using (can_see_branch(branch_id));
create policy items_insert on inventory_items for insert to authenticated
  with check (can_stock() and can_see_branch(branch_id));
create policy items_update on inventory_items for update to authenticated
  using (can_stock() and can_see_branch(branch_id)) with check (can_stock() and can_see_branch(branch_id));

create policy moves_read on inventory_moves for select to authenticated using (can_see_branch(branch_id));
create policy moves_insert on inventory_moves for insert to authenticated
  with check (can_stock() and can_see_branch(branch_id));

-- ---------- Grants ----------
grant select, insert, update, delete on expense_rules, expenses, other_cash_in, inventory_items, inventory_moves to authenticated;
grant usage on all sequences in schema public to authenticated;

revoke update, delete on expenses from authenticated;          -- decisions go through approve/reject functions
revoke update, delete on other_cash_in from authenticated;     -- fix mistakes with a new entry
revoke insert, delete on expense_rules from authenticated;
revoke update, delete on inventory_moves from authenticated;   -- stock history is permanent
revoke delete on inventory_items from authenticated;           -- retire an item with active = false
revoke update on inventory_items from authenticated;
grant update (name, category, unit, reorder_level, unit_cost, active) on inventory_items to authenticated;
