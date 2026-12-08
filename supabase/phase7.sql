-- EJ GRPHX Orders & Sales System — Phase 7 (Packing and delivery workflow)
-- Run AFTER phase6.sql, once, in Supabase > SQL Editor.

alter type production_stage add value if not exists 'Printing Preparation' after 'Design';
alter type production_stage add value if not exists 'Sublimation Printing' after 'Printing';
alter type production_stage add value if not exists 'Packing' after 'Quality Control';
alter type production_stage add value if not exists 'Delivery / Release' after 'Completed';

create index if not exists job_orders_order_date_idx on job_orders (order_date);
create index if not exists production_logs_created_at_idx on production_logs (created_at);
create index if not exists inventory_moves_branch_created_at_idx on inventory_moves (branch_id, created_at desc);

create table job_order_deliveries (
  id uuid primary key default gen_random_uuid(),
  job_order_id uuid not null references job_orders(id) on delete restrict,
  branch_id uuid not null references branches(id),
  delivery_date date not null default current_date,
  note text,
  delivered_by uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);

create table job_order_delivery_items (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references job_order_deliveries(id) on delete cascade,
  job_order_item_id uuid not null references job_order_items(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unique (delivery_id, job_order_item_id)
);
create index on job_order_deliveries (job_order_id, delivery_date desc);
create index on job_order_delivery_items (job_order_item_id);

alter table job_order_deliveries enable row level security;
alter table job_order_delivery_items enable row level security;

create policy delivery_read on job_order_deliveries
  for select to authenticated using (can_see_branch(branch_id));
create policy delivery_items_read on job_order_delivery_items
  for select to authenticated
  using (exists (
    select 1 from job_order_deliveries d
    where d.id = delivery_id and can_see_branch(d.branch_id)
  ));

grant select on job_order_deliveries, job_order_delivery_items to authenticated;
revoke insert, update, delete on job_order_deliveries, job_order_delivery_items from authenticated;

create trigger activity_job_order_deliveries after insert on job_order_deliveries
  for each row execute function trg_activity();
create trigger activity_job_order_delivery_items after insert on job_order_delivery_items
  for each row execute function trg_activity();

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

  select coalesce(sum(quantity), 0)::bigint into ordered_qty
  from job_order_items where job_order_id = new.id;
  select coalesce(sum(di.quantity), 0)::bigint into delivered_qty
  from job_order_delivery_items di
  join job_order_deliveries d on d.id = di.delivery_id
  where d.job_order_id = new.id;

  if new.status = 'Partially Delivered' and (delivered_qty <= 0 or delivered_qty >= ordered_qty) then
    raise exception 'Partially Delivered requires a nonzero release below the full ordered quantity.';
  end if;
  if new.status = 'Completed' and (ordered_qty <= 0 or delivered_qty <> ordered_qty) then
    raise exception 'Completed requires delivery of every ordered unit.';
  end if;
  return new;
end $$;

create trigger job_order_delivery_status_guard
  before insert or update of status on job_orders
  for each row execute function trg_validate_job_order_delivery_status();

create or replace function set_stage(jo uuid, new_stage production_stage) returns void
  language plpgsql security definer set search_path = public as $$
declare b uuid; cur job_status;
begin
  if not can_produce() then raise exception 'You are not allowed to move production jobs.'; end if;
  select branch_id, status into b, cur from job_orders where id = jo;
  if b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;
  if cur in ('Cancelled', 'Completed') then raise exception 'This job order is closed.'; end if;
  if new_stage <> 'Pending' and cur in ('Pending', 'Awaiting Downpayment') then
    raise exception 'Confirm the downpayment first (status is still %).', cur;
  end if;
  if new_stage = 'Delivery / Release' and cur not in ('Ready for Pickup', 'Partially Delivered') then
    raise exception 'The job must be ready for pickup before it can enter delivery or release.';
  end if;

  update job_orders set
    stage = new_stage,
    status = case new_stage
      when 'Design' then 'Design Preparation'::job_status
      when 'Printing Preparation' then 'In Production'::job_status
      when 'Printing' then 'In Production'::job_status
      when 'Sublimation Printing' then 'In Production'::job_status
      when 'Cutting' then 'In Production'::job_status
      when 'Heat Press' then 'In Production'::job_status
      when 'Sewing' then 'In Production'::job_status
      when 'Quality Control' then 'Quality Control'::job_status
      when 'Packing' then 'In Production'::job_status
      when 'Completed' then 'Ready for Pickup'::job_status
      else status
    end
  where id = jo;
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

    select quantity into ordered_qty
    from job_order_items
    where id = line_item_id and job_order_id = jo;
    if not found then raise exception 'A delivered item does not belong to this job order.'; end if;

    select coalesce(sum(di.quantity), 0)::bigint into previously_delivered
    from job_order_delivery_items di
    join job_order_deliveries d on d.id = di.delivery_id
    where d.job_order_id = jo and di.job_order_item_id = line_item_id;
    if previously_delivered + line_qty > ordered_qty then
      raise exception 'Delivered quantity would exceed the ordered quantity.';
    end if;

    insert into job_order_delivery_items (delivery_id, job_order_item_id, quantity)
    values (delivery_id, line_item_id, line_qty);
  end loop;

  select coalesce(sum(i.quantity), 0)::bigint,
         coalesce(sum(delivered.quantity), 0)::bigint
    into all_ordered, all_delivered
  from job_order_items i
  left join lateral (
    select sum(di.quantity) as quantity
    from job_order_delivery_items di
    join job_order_deliveries d on d.id = di.delivery_id
    where d.job_order_id = jo and di.job_order_item_id = i.id
  ) delivered on true
  where i.job_order_id = jo;

  update job_orders
  set stage = 'Delivery / Release',
      status = case when all_delivered >= all_ordered then 'Completed'::job_status else 'Partially Delivered'::job_status end
  where id = jo;
end $$;

revoke all on function record_job_order_delivery(uuid, jsonb, date, text) from public, anon;
grant execute on function record_job_order_delivery(uuid, jsonb, date, text) to authenticated;
