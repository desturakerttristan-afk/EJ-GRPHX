-- EJ GRPHX Orders & Sales System — Phase 13 (safe edits for delivered Job Orders)
-- Run AFTER phase12.sql in Supabase SQL Editor.

begin;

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
  v_product text;
  v_description text;
  v_item_id_text text;
  v_line_item_id uuid;
  v_submitted_item_ids uuid[] := array[]::uuid[];
  v_quantity integer;
  v_delivered_for_item bigint;
  v_new_quantity_total bigint := 0;
  v_delivered_total bigint := 0;
  v_unit_price numeric;
  v_subtotal numeric := 0;
  v_total numeric;
  v_status_after_edit job_status;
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
    or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 8 then
    raise exception 'Add between one and eight product lines.';
  end if;

  select jo.branch_id, jo.status, jo.customer_id, jo.amount_paid
    into b, cur, customer, paid
  from job_orders as jo
  where jo.id = p_jo
  for update;
  if not found or b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;

  select coalesce(sum(delivery_item.quantity), 0)::bigint
    into v_delivered_total
  from job_order_delivery_items as delivery_item
  join job_order_deliveries as delivery on delivery.id = delivery_item.delivery_id
  where delivery.job_order_id = p_jo;

  for line in select value from jsonb_array_elements(p_items)
  loop
    v_product := btrim(coalesce(line ->> 'product_category', ''));
    if v_product = '' then raise exception 'Each product line needs a product category.'; end if;
    if coalesce(line ->> 'quantity', '') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'Each product quantity must be a positive whole number.';
    end if;
    if coalesce(line ->> 'unit_price', '') !~ '^[0-9]{1,10}(\.[0-9]{1,6})?$' then
      raise exception 'Each unit price must be a nonnegative amount with at most six decimal places.';
    end if;

    v_quantity := (line ->> 'quantity')::integer;
    v_unit_price := (line ->> 'unit_price')::numeric;
    v_subtotal := v_subtotal + round(v_quantity * v_unit_price, 2);
    v_new_quantity_total := v_new_quantity_total + v_quantity;

    v_item_id_text := nullif(btrim(coalesce(line ->> 'item_id', '')), '');
    if v_item_id_text is not null then
      if v_item_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'A product line has an invalid item reference.';
      end if;
      v_line_item_id := v_item_id_text::uuid;
      if v_line_item_id = any(v_submitted_item_ids) then
        raise exception 'A product line was submitted more than once.';
      end if;
      if not exists (
        select 1 from job_order_items as item
        where item.id = v_line_item_id and item.job_order_id = p_jo
      ) then
        raise exception 'A product line does not belong to this Job Order.';
      end if;

      select coalesce(sum(delivery_item.quantity), 0)::bigint
        into v_delivered_for_item
      from job_order_delivery_items as delivery_item
      join job_order_deliveries as delivery on delivery.id = delivery_item.delivery_id
      where delivery.job_order_id = p_jo
        and delivery_item.job_order_item_id = v_line_item_id;
      if v_quantity < v_delivered_for_item then
        raise exception 'Product quantity cannot be less than the % already delivered.', v_delivered_for_item;
      end if;
      v_submitted_item_ids := array_append(v_submitted_item_ids, v_line_item_id);
    end if;
  end loop;

  if v_new_quantity_total < v_delivered_total then
    raise exception 'Total product quantity cannot be less than the quantity already delivered.';
  end if;
  if exists (
    select 1
    from job_order_items as item
    where item.job_order_id = p_jo
      and exists (
        select 1 from job_order_delivery_items as delivery_item
        where delivery_item.job_order_item_id = item.id
      )
      and not (item.id = any(v_submitted_item_ids))
  ) then
    raise exception 'Product lines with recorded deliveries cannot be removed.';
  end if;

  if v_subtotal > 9999999999.99 then raise exception 'Subtotal is above the maximum allowed amount.'; end if;
  if p_discount > v_subtotal then raise exception 'Discount cannot be more than the subtotal.'; end if;
  v_total := v_subtotal - p_discount;
  if paid > v_total then raise exception 'The new total cannot be less than payments already recorded.'; end if;

  delete from job_order_items as item
  where item.job_order_id = p_jo
    and not (item.id = any(v_submitted_item_ids))
    and not exists (
      select 1 from job_order_delivery_items as delivery_item
      where delivery_item.job_order_item_id = item.id
    );

  for line in select value from jsonb_array_elements(p_items)
  loop
    v_product := btrim(line ->> 'product_category');
    v_description := nullif(btrim(coalesce(line ->> 'description', '')), '');
    v_quantity := (line ->> 'quantity')::integer;
    v_unit_price := (line ->> 'unit_price')::numeric;
    v_item_id_text := nullif(btrim(coalesce(line ->> 'item_id', '')), '');

    if v_item_id_text is null then
      insert into job_order_items (job_order_id, product_category, description, quantity, unit_price)
      values (p_jo, v_product, v_description, v_quantity, v_unit_price);
    else
      v_line_item_id := v_item_id_text::uuid;
      update job_order_items
      set product_category = v_product,
          description = v_description,
          quantity = v_quantity,
          unit_price = v_unit_price
      where id = v_line_item_id and job_order_id = p_jo;
      if not found then raise exception 'A product line could not be updated.'; end if;
    end if;
  end loop;

  v_status_after_edit := cur;
  if cur <> 'Cancelled' and v_delivered_total > 0 then
    v_status_after_edit := case
      when v_delivered_total = v_new_quantity_total then 'Completed'::job_status
      else 'Partially Delivered'::job_status
    end;
  end if;

  update job_orders
  set order_date = p_order_date,
      deadline = p_deadline,
      discount = p_discount,
      assigned_staff = p_assigned_staff,
      production_notes = nullif(btrim(p_production_notes), ''),
      status = v_status_after_edit
  where id = p_jo;

  return customer;
end $$;

revoke all on function edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb) from public, anon;
grant execute on function edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb) to authenticated;

commit;
