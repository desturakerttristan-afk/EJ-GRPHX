-- EJ GRPHX Orders & Sales System — Phase 12 (branch-scoped owner accounts)
-- Run AFTER phase11.sql in Supabase SQL Editor.

begin;

create or replace function can_see_branch(b uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(b = my_branch(), false) $$;

create or replace function activity_log_branch_allowed(
  p_table_name text,
  p_old_data jsonb,
  p_new_data jsonb
) returns boolean
  language plpgsql stable security definer set search_path = public as $$
declare
  row_branch uuid;
  related_id uuid;
begin
  row_branch := coalesce(
    nullif(p_new_data ->> 'branch_id', '')::uuid,
    nullif(p_old_data ->> 'branch_id', '')::uuid
  );

  if row_branch is null and p_table_name in ('production_logs', 'production_costs') then
    related_id := coalesce(
      nullif(p_new_data ->> 'job_order_id', '')::uuid,
      nullif(p_old_data ->> 'job_order_id', '')::uuid
    );
    select jo.branch_id into row_branch
    from job_orders as jo
    where jo.id = related_id;
  elsif row_branch is null and p_table_name = 'job_order_delivery_items' then
    related_id := coalesce(
      nullif(p_new_data ->> 'delivery_id', '')::uuid,
      nullif(p_old_data ->> 'delivery_id', '')::uuid
    );
    select delivery.branch_id into row_branch
    from job_order_deliveries as delivery
    where delivery.id = related_id;
  end if;

  return row_branch is not null and row_branch = my_branch();
end $$;

revoke all on function activity_log_branch_allowed(text, jsonb, jsonb) from public, anon;
grant execute on function activity_log_branch_allowed(text, jsonb, jsonb) to authenticated;

drop policy if exists activity_owner on activity_log;
create policy activity_owner on activity_log for select to authenticated
  using (my_role() = 'owner' and activity_log_branch_allowed(table_name, old_data, new_data));

create or replace function void_expense(exp uuid, reason text) returns void
  language plpgsql security definer set search_path = public as $$
declare
  e expenses%rowtype;
begin
  if my_role() <> 'owner' then raise exception 'Only the owner can void an expense.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for voiding.'; end if;
  select * into e from expenses where id = exp for update;
  if not found or not can_see_branch(e.branch_id) then raise exception 'Expense not found.'; end if;
  if e.status <> 'Approved' then raise exception 'Only approved expenses can be voided (this one is %).', e.status; end if;
  update expenses set status = 'Voided', decided_at = now(), reject_reason = trim(reason) where id = exp;
end $$;

commit;
