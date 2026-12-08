-- EJ GRPHX Orders & Sales System — Phase 25 (Production sequence and approval rules)
-- Run AFTER phase24.sql has committed, once, in Supabase > SQL Editor.

create or replace function can_approve_production_stage(stage production_stage) returns boolean
  language sql stable security definer set search_path = public as $$
select coalesce(
  case
    when stage = 'Manager Approval' then my_role() = 'manager'
    else my_role() in ('owner', 'manager')
      or case stage
        when 'Pending' then my_role() = 'cashier'
        when 'Design' then my_role() = 'designer'
        when 'Delivery / Release' then my_role() in ('owner', 'manager')
        else my_role() = 'production'
      end
  end,
  false
)
$$;

create or replace function set_stage(jo uuid, new_stage production_stage) returns void
  language plpgsql security definer set search_path = public as $$
declare
  b uuid;
  cur job_status;
  current_stage production_stage;
  expected_next production_stage;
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

revoke all on function can_approve_production_stage(production_stage) from public, anon;
grant execute on function can_approve_production_stage(production_stage) to authenticated;
revoke all on function set_stage(uuid, production_stage) from public, anon;
grant execute on function set_stage(uuid, production_stage) to authenticated;
