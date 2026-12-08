-- Phase 4: normalize stock counts to whole units.
-- Run once in Supabase SQL Editor after phase3.sql.
-- Existing movement deltas are recalculated from consecutive rounded balances.
-- Entries that become zero are preserved in the private rounding archive.

begin;

create table inventory_move_rounding_archive (
  original_move_id uuid primary key,
  item_id uuid not null,
  branch_id uuid not null,
  kind stock_kind not null,
  original_qty_change numeric(12,2) not null,
  rounded_qty_change numeric(12,0) not null,
  reason text,
  job_order_id uuid,
  moved_by uuid,
  created_at timestamptz not null,
  archived_at timestamptz not null default now()
);
revoke all on table inventory_move_rounding_archive from public, anon, authenticated;

do $$
begin
  if exists (
    select 1
    from inventory_items i
    where i.stock_qty <> coalesce((
      select sum(m.qty_change)
      from inventory_moves m
      where m.item_id = i.id
    ), 0)
  ) then
    raise exception 'Inventory balances do not match movement history. Reconcile stock before running phase4.sql.';
  end if;
end $$;

create temporary table inventory_move_rounding_work on commit drop as
with balances as (
  select
    id,
    item_id,
    branch_id,
    kind,
    qty_change,
    reason,
    job_order_id,
    moved_by,
    created_at,
    sum(qty_change) over (
      partition by item_id
      order by created_at, id
      rows between unbounded preceding and current row
    ) as balance_after
  from inventory_moves
), rounded_balances as (
  select
    *,
    round(balance_after) as rounded_after,
    coalesce(round(lag(balance_after) over (partition by item_id order by created_at, id)), 0) as rounded_before
  from balances
)
select
  id,
  item_id,
  branch_id,
  kind,
  qty_change as original_qty_change,
  (rounded_after - rounded_before)::numeric(12,0) as rounded_qty_change,
  reason,
  job_order_id,
  moved_by,
  created_at
from rounded_balances;

insert into inventory_move_rounding_archive (
  original_move_id,
  item_id,
  branch_id,
  kind,
  original_qty_change,
  rounded_qty_change,
  reason,
  job_order_id,
  moved_by,
  created_at
)
select
  id,
  item_id,
  branch_id,
  kind,
  original_qty_change,
  rounded_qty_change,
  reason,
  job_order_id,
  moved_by,
  created_at
from inventory_move_rounding_work
where original_qty_change <> rounded_qty_change;

alter table inventory_moves disable trigger activity_inventory_moves;
alter table inventory_items disable trigger activity_inventory_items;

update inventory_moves m
set qty_change = w.rounded_qty_change
from inventory_move_rounding_work w
where m.id = w.id
  and w.rounded_qty_change <> 0
  and m.qty_change <> w.rounded_qty_change;

delete from inventory_moves m
using inventory_move_rounding_work w
where m.id = w.id
  and w.rounded_qty_change = 0;

update inventory_items i
set
  stock_qty = coalesce((
    select sum(m.qty_change)
    from inventory_moves m
    where m.item_id = i.id
  ), 0),
  reorder_level = round(i.reorder_level);

alter table inventory_items
  alter column stock_qty type numeric(12,0) using round(stock_qty)::numeric(12,0),
  alter column reorder_level type numeric(12,0) using round(reorder_level)::numeric(12,0);
alter table inventory_moves
  alter column qty_change type numeric(12,0) using qty_change::numeric(12,0);

alter table inventory_items enable trigger activity_inventory_items;
alter table inventory_moves enable trigger activity_inventory_moves;

commit;
