-- EJ GRPHX Orders & Sales System — Phase 20 (allow cashiers to create Job Orders)
-- Run AFTER phase19.sql in Supabase SQL Editor.

begin;

drop policy if exists jo_insert on public.job_orders;
create policy jo_insert on public.job_orders for insert to authenticated
  with check (
    my_role() in ('owner', 'manager', 'cashier')
    and can_see_branch(branch_id)
    and exists (select 1 from public.customers c where c.id = customer_id)
  );

drop policy if exists items_write on public.job_order_items;
drop policy if exists items_insert on public.job_order_items;
create policy items_insert on public.job_order_items for insert to authenticated
  with check (
    exists (
      select 1
      from public.job_orders j
      where j.id = job_order_id
        and (
          my_role() in ('owner', 'manager')
          or (my_role() = 'cashier' and j.prepared_by = auth.uid())
        )
    )
  );

drop policy if exists items_update on public.job_order_items;
create policy items_update on public.job_order_items for update to authenticated
  using (
    my_role() in ('owner', 'manager')
    and exists (select 1 from public.job_orders j where j.id = job_order_id)
  )
  with check (
    my_role() in ('owner', 'manager')
    and exists (select 1 from public.job_orders j where j.id = job_order_id)
  );

drop policy if exists items_delete on public.job_order_items;
create policy items_delete on public.job_order_items for delete to authenticated
  using (
    my_role() in ('owner', 'manager')
    and exists (select 1 from public.job_orders j where j.id = job_order_id)
  );

commit;
