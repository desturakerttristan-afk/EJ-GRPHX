-- EJ GRPHX Orders & Sales System — Phase 21 (allow cashiers to edit Job Orders)
-- Run AFTER phase20.sql in Supabase SQL Editor.

begin;

create or replace function public.edit_job_order(
  p_jo uuid,
  p_order_date date,
  p_deadline date,
  p_discount numeric,
  p_assigned_staff jsonb,
  p_production_notes text,
  p_items jsonb
) returns uuid
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(my_role()::text, '') not in ('owner', 'manager', 'cashier') then
    raise exception 'Only owners, managers, or cashiers can edit Job Orders.';
  end if;

  return public.edit_job_order_internal(
    p_jo,
    p_order_date,
    p_deadline,
    p_discount,
    p_assigned_staff,
    p_production_notes,
    p_items
  );
end $$;

revoke all on function public.edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb)
  from public, anon;
grant execute on function public.edit_job_order(uuid, date, date, numeric, jsonb, text, jsonb)
  to authenticated;

notify pgrst, 'reload schema';

commit;
