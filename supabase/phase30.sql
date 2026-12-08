-- Phase 30: deduct recipe materials when a manager starts production.
-- Run after phase29.sql in Supabase SQL Editor.

begin;

alter table public.inventory_items
  alter column stock_qty type numeric(12,4) using stock_qty::numeric(12,4);
alter table public.inventory_moves
  alter column qty_change type numeric(12,4) using qty_change::numeric(12,4);

update public.production_costs pc
set materials_cost_details = (
  select coalesce(
    jsonb_agg(
      entry.detail || jsonb_build_object('inventory_item_id', item.id)
      order by entry.ordinality
    ),
    '[]'::jsonb
  )
  from jsonb_array_elements(pc.materials_cost_details)
    with ordinality as entry(detail, ordinality)
  left join public.inventory_items item
    on item.branch_id = (
      select jo.branch_id from public.job_orders jo where jo.id = pc.job_order_id
    )
   and item.name = entry.detail ->> 'material_name'
)
where jsonb_typeof(pc.materials_cost_details) = 'array'
  and exists (
    select 1
    from jsonb_array_elements(pc.materials_cost_details) as entry(detail)
    where not (entry.detail ? 'inventory_item_id')
  );

create or replace function public.snapshot_job_order_material_costs(jo uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare
  order_branch uuid;
  order_created_at timestamptz;
  missing_products text[];
  detail_rows jsonb;
  calculated_cost numeric(12,2);
begin
  if not can_sell() then raise exception 'You are not allowed to create Job Orders.'; end if;

  select branch_id, created_at into order_branch, order_created_at
  from job_orders where id = jo;
  if not found or not can_see_branch(order_branch) then raise exception 'Job Order not found.'; end if;
  if order_created_at < now() - interval '15 minutes' then
    raise exception 'Automatic costing can only be captured when a new Job Order is created.';
  end if;
  if exists (select 1 from production_costs where job_order_id = jo) then
    raise exception 'Production costing has already been captured for this Job Order.';
  end if;

  select coalesce(array_agg(distinct line.product_category order by line.product_category), '{}')
  into missing_products
  from job_order_items line
  where line.job_order_id = jo
    and not exists (
      select 1
      from production_cost_recipes recipe
      join inventory_items material
        on material.id = recipe.inventory_item_id
       and material.branch_id = recipe.branch_id
       and material.active
      where recipe.branch_id = order_branch
        and recipe.product_category = line.product_category
    );

  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_category', line.product_category,
          'inventory_item_id', material.id,
          'material_name', material.name,
          'quantity', round(line.quantity * recipe.quantity_per_product, 4),
          'unit', material.unit,
          'unit_cost', material.unit_cost,
          'total_cost', round(line.quantity * recipe.quantity_per_product * material.unit_cost, 2)
        )
        order by line.product_category, material.name
      ),
      '[]'::jsonb
    ),
    round(coalesce(sum(round(line.quantity * recipe.quantity_per_product * material.unit_cost, 2)), 0), 2)
  into detail_rows, calculated_cost
  from job_order_items line
  join production_cost_recipes recipe
    on recipe.branch_id = order_branch
   and recipe.product_category = line.product_category
  join inventory_items material
    on material.id = recipe.inventory_item_id
   and material.branch_id = recipe.branch_id
   and material.active
  where line.job_order_id = jo;

  insert into production_costs (
    job_order_id,
    materials_cost,
    materials_cost_status,
    materials_cost_details,
    materials_cost_missing_products,
    updated_at,
    updated_by
  ) values (
    jo,
    case when cardinality(missing_products) = 0 then calculated_cost else null end,
    case when cardinality(missing_products) = 0 then 'complete' else 'missing_recipe' end,
    detail_rows,
    missing_products,
    now(),
    auth.uid()
  );
end $$;

create or replace function public.set_stage(jo uuid, new_stage production_stage) returns void
  language plpgsql security definer set search_path = public as $$
declare
  b uuid;
  cur job_status;
  current_stage production_stage;
  expected_next production_stage;
  cost_status text;
  detail_rows jsonb;
  missing_product text;
  material record;
begin
  select branch_id, status, stage into b, cur, current_stage
  from job_orders
  where id = jo
  for update;
  if b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;
  if cur in ('Cancelled', 'Completed') then raise exception 'This job order is closed.'; end if;
  if not can_approve_production_stage(current_stage) then
    raise exception 'You do not have permission to approve the % stage.', current_stage;
  end if;

  expected_next := case current_stage
    when 'Pending' then 'Design'::production_stage
    when 'Design' then 'Manager Approval'::production_stage
    when 'Manager Approval' then 'Printing Preparation'::production_stage
    when 'Printing Preparation' then 'Printing'::production_stage
    when 'Printing' then 'Heat Press'::production_stage
    when 'Heat Press' then 'Cutting'::production_stage
    when 'Cutting' then 'Sewing'::production_stage
    when 'Sewing' then 'Quality Control'::production_stage
    when 'Quality Control' then 'Packing'::production_stage
    when 'Packing' then 'Completed'::production_stage
    when 'Completed' then 'Delivery / Release'::production_stage
    else null
  end;
  if expected_next is null then
    raise exception 'Delivery / Release is completed by recording a delivery.';
  end if;
  if new_stage is distinct from expected_next then
    raise exception 'Approve stages in order. The next stage is %.', expected_next;
  end if;
  if current_stage = 'Pending' and cur in ('Pending', 'Awaiting Downpayment') then
    raise exception 'Confirm the downpayment first (status is still %).', cur;
  end if;
  if new_stage = 'Delivery / Release' and cur not in ('Ready for Pickup', 'Partially Delivered') then
    raise exception 'The job must be ready for pickup before it can enter delivery or release.';
  end if;

  if current_stage = 'Manager Approval' and new_stage = 'Printing Preparation' then
    if not exists (select 1 from job_order_items where job_order_id = jo) then
      raise exception 'Automatic material issue failed: this Job Order has no product lines.';
    end if;

    select materials_cost_status, materials_cost_details
    into cost_status, detail_rows
    from production_costs
    where job_order_id = jo;

    if found and cost_status = 'complete' then
      if jsonb_typeof(detail_rows) <> 'array' or jsonb_array_length(detail_rows) = 0 then
        raise exception 'Automatic material issue failed: no recipe quantities were captured for this Job Order.';
      end if;
      if exists (
        select 1
        from jsonb_array_elements(detail_rows) as requirement(value)
        where coalesce(requirement.value ->> 'inventory_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or coalesce(requirement.value ->> 'quantity', '') !~ '^[0-9]+([.][0-9]{1,4})?$'
      ) then
        raise exception 'Automatic material issue failed: a saved material snapshot is incomplete. Contact the owner before starting production.';
      end if;

      for material in
        with required as (
          select
            (requirement.value ->> 'inventory_item_id')::uuid as item_id,
            sum((requirement.value ->> 'quantity')::numeric) as quantity
          from jsonb_array_elements(detail_rows) as requirement(value)
          group by (requirement.value ->> 'inventory_item_id')::uuid
        ), issued as (
          select item_id, sum(abs(qty_change)) as quantity
          from inventory_moves
          where job_order_id = jo and kind = 'Stock Out'
          group by item_id
        )
        select
          required.item_id,
          greatest(round(required.quantity - coalesce(issued.quantity, 0), 4), 0)::numeric(12,4) as quantity
        from required
        left join issued on issued.item_id = required.item_id
        where required.quantity > coalesce(issued.quantity, 0)
      loop
        insert into inventory_moves (item_id, kind, qty_change, reason, job_order_id)
        values (material.item_id, 'Stock Out', -material.quantity, 'Automatic recipe issue at production start', jo);
      end loop;
    else
      select line.product_category into missing_product
      from job_order_items line
      where line.job_order_id = jo
        and not exists (
          select 1
          from production_cost_recipes recipe
          join inventory_items item
            on item.id = recipe.inventory_item_id
           and item.branch_id = recipe.branch_id
           and item.active
          where recipe.branch_id = b
            and recipe.product_category = line.product_category
        )
      order by line.product_category
      limit 1;
      if found then
        raise exception 'Automatic material issue failed: no active material recipe is configured for product category "%". Configure its recipe before starting production.', missing_product;
      end if;

      for material in
        with required as (
          select
            recipe.inventory_item_id as item_id,
            round(sum(line.quantity::numeric * recipe.quantity_per_product), 4) as quantity
          from job_order_items line
          join production_cost_recipes recipe
            on recipe.branch_id = b
           and recipe.product_category = line.product_category
          join inventory_items item
            on item.id = recipe.inventory_item_id
           and item.branch_id = recipe.branch_id
           and item.active
          where line.job_order_id = jo
          group by recipe.inventory_item_id
        ), issued as (
          select item_id, sum(abs(qty_change)) as quantity
          from inventory_moves
          where job_order_id = jo and kind = 'Stock Out'
          group by item_id
        )
        select
          required.item_id,
          greatest(round(required.quantity - coalesce(issued.quantity, 0), 4), 0)::numeric(12,4) as quantity
        from required
        left join issued on issued.item_id = required.item_id
        where required.quantity > coalesce(issued.quantity, 0)
      loop
        insert into inventory_moves (item_id, kind, qty_change, reason, job_order_id)
        values (material.item_id, 'Stock Out', -material.quantity, 'Automatic recipe issue at production start', jo);
      end loop;
    end if;
  end if;

  update job_orders set
    stage = new_stage,
    status = case new_stage
      when 'Design' then 'Design Preparation'::job_status
      when 'Manager Approval' then 'For Approval'::job_status
      when 'Printing Preparation' then 'In Production'::job_status
      when 'Printing' then 'In Production'::job_status
      when 'Heat Press' then 'In Production'::job_status
      when 'Cutting' then 'In Production'::job_status
      when 'Sewing' then 'In Production'::job_status
      when 'Quality Control' then 'Quality Control'::job_status
      when 'Packing' then 'In Production'::job_status
      when 'Completed' then 'Ready for Pickup'::job_status
      else status
    end
  where id = jo;
end $$;

revoke all on function public.snapshot_job_order_material_costs(uuid) from public;
grant execute on function public.snapshot_job_order_material_costs(uuid) to authenticated;
revoke all on function public.set_stage(uuid, production_stage) from public, anon;
grant execute on function public.set_stage(uuid, production_stage) to authenticated;

commit;
