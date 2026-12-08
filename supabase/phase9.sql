-- EJ GRPHX Orders & Sales System — Phase 9 (Delivery function repair)
-- Run AFTER phase8.sql. Replaces the delivery routines with explicit aliases.

create or replace function trg_validate_job_order_delivery_status() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  ordered_qty bigint;
  delivered_qty bigint;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  if new.status not in ('Partially Delivered', 'Completed') then
    return new;
  end if;

  select coalesce(sum(item.quantity), 0)::bigint into ordered_qty
  from job_order_items as item
  where item.job_order_id = new.id;

  select coalesce(sum(delivery_item.quantity), 0)::bigint into delivered_qty
  from job_order_delivery_items as delivery_item
  join job_order_deliveries as delivery on delivery.id = delivery_item.delivery_id
  where delivery.job_order_id = new.id;

  if new.status = 'Partially Delivered' and (delivered_qty <= 0 or delivered_qty >= ordered_qty) then
    raise exception 'Partially Delivered requires a nonzero release below the full ordered quantity.';
  end if;
  if new.status = 'Completed' and (ordered_qty <= 0 or delivered_qty <> ordered_qty) then
    raise exception 'Completed requires delivery of every ordered unit.';
  end if;
  return new;
end $$;

create or replace function record_job_order_delivery(
  jo uuid,
  delivered_items jsonb,
  delivery_date date,
  delivery_note text
) returns void
  language plpgsql security definer set search_path = public as $$
declare
  b uuid;
  cur job_status;
  line jsonb;
  line_item_id uuid;
  line_qty integer;
  ordered_qty integer;
  previously_delivered bigint;
  delivery_id uuid;
  all_ordered bigint;
  all_delivered bigint;
begin
  if not (can_produce() or can_sell()) then
    raise exception 'You are not allowed to record deliveries.';
  end if;
  if delivered_items is null or jsonb_typeof(delivered_items) <> 'array' then
    raise exception 'Delivered quantities must be sent as a list.';
  end if;
  if jsonb_array_length(delivered_items) = 0 then
    raise exception 'Enter at least one delivered quantity.';
  end if;
  if delivery_date is null or delivery_date > current_date then
    raise exception 'Delivery date cannot be in the future.';
  end if;
  if length(coalesce(delivery_note, '')) > 500 then
    raise exception 'Delivery note must be 500 characters or fewer.';
  end if;

  select branch_id, status into b, cur from job_orders where id = jo for update;
  if b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;
  if cur not in ('Ready for Pickup', 'Partially Delivered') then
    raise exception 'Only ready or partially delivered job orders can be released.';
  end if;

  insert into job_order_deliveries (job_order_id, branch_id, delivery_date, note, delivered_by)
  values (jo, b, delivery_date, nullif(trim(delivery_note), ''), auth.uid())
  returning id into delivery_id;

  for line in select value from jsonb_array_elements(delivered_items)
  loop
    if coalesce(line ->> 'item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(line ->> 'quantity', '') !~ '^[1-9][0-9]*$' then
      raise exception 'Each delivery line needs a valid item and a positive whole quantity.';
    end if;
    line_item_id := (line ->> 'item_id')::uuid;
    line_qty := (line ->> 'quantity')::integer;

    select item.quantity into ordered_qty
    from job_order_items as item
    where item.id = line_item_id and item.job_order_id = jo;
    if not found then raise exception 'A delivered item does not belong to this job order.'; end if;

    select coalesce(sum(delivery_item.quantity), 0)::bigint into previously_delivered
    from job_order_delivery_items as delivery_item
    join job_order_deliveries as delivery on delivery.id = delivery_item.delivery_id
    where delivery.job_order_id = jo and delivery_item.job_order_item_id = line_item_id;
    if previously_delivered + line_qty > ordered_qty then
      raise exception 'Delivered quantity would exceed the ordered quantity.';
    end if;

    insert into job_order_delivery_items (delivery_id, job_order_item_id, quantity)
    values (delivery_id, line_item_id, line_qty);
  end loop;

  select coalesce(sum(item.quantity), 0)::bigint,
         coalesce(sum(delivered.quantity), 0)::bigint
    into all_ordered, all_delivered
  from job_order_items as item
  left join lateral (
    select sum(delivery_item.quantity) as quantity
    from job_order_delivery_items as delivery_item
    join job_order_deliveries as delivery on delivery.id = delivery_item.delivery_id
    where delivery.job_order_id = jo and delivery_item.job_order_item_id = item.id
  ) as delivered on true
  where item.job_order_id = jo;

  update job_orders
  set stage = 'Delivery / Release',
      status = case when all_delivered >= all_ordered then 'Completed'::job_status else 'Partially Delivered'::job_status end
  where id = jo;
end $$;

revoke all on function record_job_order_delivery(uuid, jsonb, date, text) from public, anon;
grant execute on function record_job_order_delivery(uuid, jsonb, date, text) to authenticated;
