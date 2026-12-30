-- Design approval is admin-only. Manager Approval remains manager-only.
-- Run in Supabase SQL Editor after the existing production workflow migrations.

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
