-- EJ GRPHX Orders & Sales System — Phase 2 (Production + Calendar)
-- Run AFTER schema.sql, once, in Supabase > SQL Editor.

create type production_stage as enum (
  'Pending','Design','Printing','Cutting','Heat Press','Sewing','Quality Control','Completed');

alter table job_orders add column stage production_stage not null default 'Pending';
create index on job_orders (deadline);

create function can_produce() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('owner','manager','designer','production'), false) $$;

create function can_manage() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('owner','manager'), false) $$;

-- Work entries: quantities, rejects and time per stage. Append-only, like payments.
create table production_logs (
  id uuid primary key default gen_random_uuid(),
  job_order_id uuid not null references job_orders(id) on delete cascade,
  stage production_stage not null,
  completed_qty integer not null default 0 check (completed_qty >= 0),
  rejected_qty integer not null default 0 check (rejected_qty >= 0),
  minutes integer not null default 0 check (minutes >= 0),
  notes text,
  worked_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);
create index on production_logs (job_order_id);

-- One costing row per Job Order. Total cost is calculated by the database.
create table production_costs (
  job_order_id uuid primary key references job_orders(id) on delete cascade,
  fabric numeric(12,2) not null default 0 check (fabric >= 0),
  sublimation_paper numeric(12,2) not null default 0 check (sublimation_paper >= 0),
  ink numeric(12,2) not null default 0 check (ink >= 0),
  printing numeric(12,2) not null default 0 check (printing >= 0),
  cutting numeric(12,2) not null default 0 check (cutting >= 0),
  heat_press numeric(12,2) not null default 0 check (heat_press >= 0),
  sewing_labor numeric(12,2) not null default 0 check (sewing_labor >= 0),
  accessories numeric(12,2) not null default 0 check (accessories >= 0),
  packaging numeric(12,2) not null default 0 check (packaging >= 0),
  other_expenses numeric(12,2) not null default 0 check (other_expenses >= 0),
  total_cost numeric(12,2) generated always as (
    fabric + sublimation_paper + ink + printing + cutting + heat_press
    + sewing_labor + accessories + packaging + other_expenses) stored,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references profiles(id)
);

-- Production staff cannot edit prices or payments, so they move jobs through these two
-- functions instead of updating job_orders directly.
create function set_stage(jo uuid, new_stage production_stage) returns void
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
  update job_orders set
    stage = new_stage,
    status = case new_stage
      when 'Design' then 'Design Preparation'::job_status
      when 'Printing' then 'In Production'::job_status
      when 'Cutting' then 'In Production'::job_status
      when 'Heat Press' then 'In Production'::job_status
      when 'Sewing' then 'In Production'::job_status
      when 'Quality Control' then 'Quality Control'::job_status
      when 'Completed' then 'Ready for Pickup'::job_status
      else status end
  where id = jo;
end $$;

create function set_job_status(jo uuid, new_status job_status) returns void
  language plpgsql security definer set search_path = public as $$
declare b uuid; cur job_status;
begin
  if not can_produce() then raise exception 'You are not allowed to change production status.'; end if;
  if new_status not in ('Design Preparation','For Approval','Approved','In Production','Quality Control','Ready for Pickup') then
    raise exception 'Production staff cannot set this status.';
  end if;
  select branch_id, status into b, cur from job_orders where id = jo;
  if b is null or not can_see_branch(b) then raise exception 'Job order not found.'; end if;
  if cur in ('Cancelled', 'Completed') then raise exception 'This job order is closed.'; end if;
  if cur in ('Pending', 'Awaiting Downpayment') then
    raise exception 'Confirm the downpayment first (status is still %).', cur;
  end if;
  update job_orders set status = new_status where id = jo;
end $$;

-- Row level security
alter table production_logs enable row level security;
alter table production_costs enable row level security;

create policy logs_read on production_logs for select to authenticated
  using (exists (select 1 from job_orders j where j.id = job_order_id));
create policy logs_insert on production_logs for insert to authenticated
  with check (can_produce() and exists (select 1 from job_orders j where j.id = job_order_id));

-- Costs and profit are for owner and manager only.
create policy costs_all on production_costs for all to authenticated
  using (can_manage() and exists (select 1 from job_orders j where j.id = job_order_id))
  with check (can_manage() and exists (select 1 from job_orders j where j.id = job_order_id));

create trigger activity_production_logs after insert or update or delete on production_logs
  for each row execute function trg_activity();
create trigger activity_production_costs after insert or update or delete on production_costs
  for each row execute function trg_activity();

grant select, insert, update, delete on production_logs, production_costs to authenticated;
revoke update, delete on production_logs from authenticated;
