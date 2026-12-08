-- EJ GRPHX Orders & Sales System — Phase 18 (limit new Job Orders to owners and managers)
-- Run AFTER phase17.sql in Supabase SQL Editor.

begin;

drop policy if exists jo_insert on public.job_orders;
create policy jo_insert on public.job_orders for insert to authenticated
  with check (
    my_role() in ('owner', 'manager')
    and can_see_branch(branch_id)
    and exists (select 1 from public.customers c where c.id = customer_id)
  );

drop policy if exists items_write on public.job_order_items;
create policy items_write on public.job_order_items for all to authenticated
  using (
    my_role() in ('owner', 'manager')
    and exists (select 1 from public.job_orders j where j.id = job_order_id)
  )
  with check (
    my_role() in ('owner', 'manager')
    and exists (select 1 from public.job_orders j where j.id = job_order_id)
  );

commit;
