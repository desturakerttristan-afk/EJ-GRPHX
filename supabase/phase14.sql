-- EJ GRPHX Orders & Sales System — Phase 14 (Job Order and production query indexes)
-- Run after phase13.sql in Supabase SQL Editor. Safe to run more than once.

begin;

-- Used to load product lines on the Production Board and Job Order details.
create index if not exists job_order_items_job_order_id_idx
  on public.job_order_items (job_order_id);

-- Used to show the newest status changes on a Job Order.
create index if not exists job_order_status_history_job_order_changed_at_idx
  on public.job_order_status_history (job_order_id, changed_at desc);

-- Used to load a Job Order's newest production work entries.
create index if not exists production_logs_job_order_created_at_idx
  on public.production_logs (job_order_id, created_at desc);

-- Used to load issued-material history without scanning all stock movements.
create index if not exists inventory_moves_job_order_issued_at_idx
  on public.inventory_moves (job_order_id, created_at desc)
  where qty_change < 0;

analyze public.job_order_items;
analyze public.job_order_status_history;
analyze public.production_logs;
analyze public.inventory_moves;

commit;

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and indexname in (
    'job_order_items_job_order_id_idx',
    'job_order_status_history_job_order_changed_at_idx',
    'production_logs_job_order_created_at_idx',
    'inventory_moves_job_order_issued_at_idx'
  )
order by indexname;
