-- EJ GRPHX Orders & Sales System — Phase 32 (require approver work entries)
-- Run after phase31.sql in Supabase SQL Editor.

begin;

create index if not exists production_logs_order_stage_worked_by_idx
  on public.production_logs (job_order_id, stage, worked_by)
  include (completed_qty, rejected_qty, minutes);

create or replace function public.require_stage_work_entry()
returns trigger
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
begin
  if new.stage is distinct from old.stage
     and old.stage in (
       'Design',
       'Printing Preparation',
       'Printing',
       'Heat Press',
       'Cutting',
       'Sewing',
       'Quality Control',
       'Packing'
     )
     and not exists (
       select 1
       from public.production_logs log
       where log.job_order_id = old.id
         and log.stage = old.stage
         and log.worked_by = auth.uid()
         and (log.completed_qty > 0 or log.rejected_qty > 0 or log.minutes > 0)
     ) then
    raise exception 'Add a work entry for % using your account before approving this stage.', old.stage;
  end if;

  return new;
end
$$;

revoke all on function public.require_stage_work_entry() from public, anon, authenticated;

drop trigger if exists job_orders_require_stage_work_entry on public.job_orders;
create trigger job_orders_require_stage_work_entry
  before update of stage on public.job_orders
  for each row
  execute function public.require_stage_work_entry();

commit;
