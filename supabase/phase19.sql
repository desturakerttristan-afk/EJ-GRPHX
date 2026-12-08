-- EJ GRPHX Orders & Sales System — Phase 19 (Owner/manager-only delivery access)
-- Run AFTER phase18.sql, once, in Supabase > SQL Editor.

begin;

create or replace function can_approve_production_stage(stage production_stage) returns boolean
  language sql stable security definer set search_path = public as $$
select coalesce(
  my_role() in ('owner', 'manager')
  or case stage
    when 'Pending' then my_role() = 'cashier'
    when 'Design' then my_role() = 'designer'
    when 'Delivery / Release' then my_role() in ('owner', 'manager')
    else my_role() = 'production'
  end,
  false
)
$$;

create or replace function guard_job_order_delivery_role() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if my_role() is null or my_role() not in ('owner', 'manager') then
    raise exception 'Only owners or managers can record deliveries.';
  end if;
  return new;
end $$;

drop policy if exists delivery_read on job_order_deliveries;
create policy delivery_read on job_order_deliveries
  for select to authenticated
  using (my_role() in ('owner', 'manager') and can_see_branch(branch_id));

drop policy if exists delivery_items_read on job_order_delivery_items;
create policy delivery_items_read on job_order_delivery_items
  for select to authenticated
  using (
    my_role() in ('owner', 'manager')
    and exists (
      select 1 from job_order_deliveries d
      where d.id = delivery_id and can_see_branch(d.branch_id)
    )
  );

commit;
