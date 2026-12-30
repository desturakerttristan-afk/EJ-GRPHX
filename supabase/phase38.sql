-- Allow production to start when recipe stock is short.
-- Available stock is issued partially; the Production Board keeps a shortage notice
-- until on-hand stock covers the remaining recipe requirement.
-- Run in Supabase SQL Editor after phase30.sql and the current production workflow migrations.

create or replace function public.can_approve_production_stage(stage production_stage) returns boolean
  language sql stable security definer set search_path = public as $$
select coalesce(
  case
    when stage = 'Manager Approval' then my_role() = 'manager'
    when stage = 'Pending' then my_role() = 'cashier'
    when stage = 'Design' then my_role() = 'owner'
    when stage in ('Completed', 'Delivery / Release') then my_role() in ('owner', 'manager')
    else my_role() = 'production'
  end,
  false
)
$$;

revoke all on function public.can_approve_production_stage(production_stage) from public, anon;
grant execute on function public.can_approve_production_stage(production_stage) to authenticated;

create or replace function public.trg_move_before_insert() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  it public.inventory_items%rowtype;
begin
  select * into it from public.inventory_items where id = new.item_id for update;
  if not found or not can_see_branch(it.branch_id) then raise exception 'Item not found.'; end if;

  if it.stock_qty + new.qty_change < 0 then
    if coalesce(current_setting('ej.allow_partial_stock_out', true), '') = 'on'
       and new.kind = 'Stock Out' then
      if it.stock_qty <= 0 then return null; end if;
      new.qty_change := -it.stock_qty;
    else
      raise exception 'Not enough stock of %: % % on hand.', it.name, it.stock_qty, it.unit;
    end if;
  end if;

  new.branch_id := it.branch_id;
  new.moved_by := auth.uid();
  update public.inventory_items set stock_qty = stock_qty + new.qty_change where id = it.id;
  return new;
end
$$;

create or replace function public.set_stage_allow_shortage(jo uuid, new_stage production_stage) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform set_config('ej.allow_partial_stock_out', 'on', true);
  perform public.set_stage(jo, new_stage);
end
$$;

revoke all on function public.set_stage_allow_shortage(uuid, production_stage) from public, anon;
grant execute on function public.set_stage_allow_shortage(uuid, production_stage) to authenticated;

create or replace function public.production_material_shortages()
returns table (
  job_order_id uuid,
  jo_number text,
  item_name text,
  unit text,
  available numeric,
  needed numeric
)
  language sql stable security definer set search_path = public as $$
  with requirements as (
    select
      jo.id as job_order_id,
      jo.jo_number,
      item.id as inventory_item_id,
      item.name as item_name,
      item.unit,
      item.stock_qty as available,
      sum((requirement.value ->> 'quantity')::numeric) as required
    from public.job_orders jo
    join public.production_costs costs on costs.job_order_id = jo.id
    cross join lateral jsonb_array_elements(costs.materials_cost_details) as requirement(value)
    join public.inventory_items item
      on item.id = (requirement.value ->> 'inventory_item_id')::uuid
     and item.branch_id = jo.branch_id
    where can_see_branch(jo.branch_id)
      and costs.materials_cost_status = 'complete'
      and jo.status <> 'Cancelled'
    group by jo.id, jo.jo_number, item.id, item.name, item.unit, item.stock_qty
  ), issued as (
    select movement.job_order_id, movement.item_id, sum(abs(movement.qty_change)) as quantity
    from public.inventory_moves movement
    where movement.kind = 'Stock Out'
    group by movement.job_order_id, movement.item_id
  )
  select
    requirement.job_order_id,
    requirement.jo_number,
    requirement.item_name,
    requirement.unit,
    requirement.available,
    greatest(requirement.required - coalesce(issued.quantity, 0), 0)::numeric(12,4) as needed
  from requirements requirement
  left join issued
    on issued.job_order_id = requirement.job_order_id
   and issued.item_id = requirement.inventory_item_id
  where requirement.available < requirement.required - coalesce(issued.quantity, 0)
    and requirement.required > coalesce(issued.quantity, 0)
  order by requirement.jo_number, requirement.item_name
$$;

revoke all on function public.production_material_shortages() from public, anon;
grant execute on function public.production_material_shortages() to authenticated;
