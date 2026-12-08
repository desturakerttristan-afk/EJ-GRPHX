-- EJ GRPHX Orders & Sales System — Phase 11 (product-level totals)
-- Run AFTER phase10.sql in Supabase SQL Editor.

begin;

alter table job_order_items drop column line_total;
alter table job_order_items
  alter column unit_price type numeric(16,6)
  using unit_price::numeric(16,6);
alter table job_order_items
  add column line_total numeric(12,2)
  generated always as (quantity * unit_price) stored;

create or replace function edit_job_order(
  p_jo uuid,
  p_order_date date,
  p_deadline date,
  p_discount numeric,
  p_assigned_staff jsonb,
  p_production_notes text,
  p_items jsonb
) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  b uuid;
  cur job_status;
  customer uuid;
  paid numeric;
  line jsonb;
  product text;
  description text;
  quantity integer;
  unit_price numeric;
  subtotal numeric := 0;
  total numeric;
begin
  if not can_sell() then raise exception 'You are not allowed to edit Job Orders.'; end if;
  if p_order_date is null then raise exception 'Choose a valid order date.'; end if;
  if p_discount is null or p_discount < 0 or round(p_discount, 2) <> p_discount then
    raise exception 'Discount must be a nonnegative amount with at most two decimal places.';
  end if;
  if p_assigned_staff is null or jsonb_typeof(p_assigned_staff) <> 'object' then
    raise exception 'Assigned staff must be sent as an object.';
  end if;
  if exists (
    select 1
    from jsonb_each(p_assigned_staff) as staff(key, value)
    where staff.key not in ('Design', 'Printing', 'Cutting', 'Heat Press', 'Sewing', 'Quality Control', 'Packing', 'Delivery')
      or jsonb_typeof(staff.value) <> 'string'
  ) then
    raise exception 'Assigned staff contains an invalid department or value.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 5 then
    raise exception 'Add between one and five product lines.';
  end if;

  select jo.branch_id, jo.status, jo.customer_id, jo.amount_paid
    into b, cur, customer, paid
  from job_orders as jo
  where jo.id = p_jo
  for update;
  if not found or b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;
  if cur in ('Cancelled', 'Completed') then raise exception 'This job order is closed.'; end if;
  if cur = 'Partially Delivered' or exists (
    select 1 from job_order_deliveries as delivery where delivery.job_order_id = p_jo
  ) then
    raise exception 'A Job Order with recorded deliveries cannot be edited.';
  end if;

  for line in select value from jsonb_array_elements(p_items)
  loop
    product := btrim(coalesce(line ->> 'product_category', ''));
    if product = '' then raise exception 'Each product line needs a product category.'; end if;
    if coalesce(line ->> 'quantity', '') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'Each product quantity must be a positive whole number.';
    end if;
    if coalesce(line ->> 'unit_price', '') !~ '^[0-9]{1,10}(\.[0-9]{1,6})?$' then
      raise exception 'Each unit price must be a nonnegative amount with at most six decimal places.';
    end if;
    quantity := (line ->> 'quantity')::integer;
    unit_price := (line ->> 'unit_price')::numeric;
    subtotal := subtotal + round(quantity * unit_price, 2);
  end loop;

  if subtotal > 9999999999.99 then raise exception 'Subtotal is above the maximum allowed amount.'; end if;
  if p_discount > subtotal then raise exception 'Discount cannot be more than the subtotal.'; end if;
  total := subtotal - p_discount;
  if paid > total then raise exception 'The new total cannot be less than payments already recorded.'; end if;

  update job_orders
  set order_date = p_order_date,
      deadline = p_deadline,
      discount = p_discount,
      assigned_staff = p_assigned_staff,
      production_notes = nullif(btrim(p_production_notes), '')
  where id = p_jo;

  delete from job_order_items where job_order_id = p_jo;
  for line in select value from jsonb_array_elements(p_items)
  loop
    product := btrim(line ->> 'product_category');
    description := nullif(btrim(coalesce(line ->> 'description', '')), '');
    quantity := (line ->> 'quantity')::integer;
    unit_price := (line ->> 'unit_price')::numeric;
    insert into job_order_items (job_order_id, product_category, description, quantity, unit_price)
    values (p_jo, product, description, quantity, unit_price);
  end loop;

  return customer;
end $$;

revoke all on function edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb) from public, anon;
grant execute on function edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb) to authenticated;

commit;
