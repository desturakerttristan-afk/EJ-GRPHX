'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { raceTimeout } from '@/lib/supabase/action-timeout';
import { getProfile } from '@/lib/auth';
import { fail, STOCK_KINDS, STOCK_ROLES } from '@/lib/format';

const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();
const num = (v: FormDataEntryValue | null) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const stockQuantity = (v: FormDataEntryValue | null) => {
  const raw = str(v).replace(/,/g, '');
  if (!raw) return 0;
  if (!/^(?:\d+|\d*\.\d{1,4})$/.test(raw)) return Number.NaN;
  const n = Number(raw);
  return Number.isFinite(n) && n <= 99999999.9999 ? n : Number.NaN;
};
const whole = (v: FormDataEntryValue | null) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isSafeInteger(n) && Math.abs(n) <= 999999999999 ? n : Number.NaN;
};

function refresh(id?: string) {
  revalidatePath('/inventory');
  revalidatePath('/');
  revalidatePath('/production');
  if (id) revalidatePath(`/inventory/${id}`);
}

export async function addItem(fd: FormData) {
  const back = '/inventory/new';
  const name = str(fd.get('name'));
  const opening = stockQuantity(fd.get('opening'));
  const reorder = whole(fd.get('reorder_level'));
  const cost = num(fd.get('unit_cost'));
  if (!name) fail(back, 'Enter the item name.');
  if (!Number.isFinite(opening) || !Number.isSafeInteger(reorder)) fail(back, 'Opening stock must have no more than 4 decimal places, and reorder level must be a whole number.');
  if (opening < 0 || reorder < 0 || cost < 0) fail(back, 'Quantities and cost cannot be negative.');

  const supabase = await createClient();
  const { data: item, error } = await supabase
    .from('inventory_items')
    .insert({
      name,
      category: str(fd.get('category')) || 'Other',
      unit: str(fd.get('unit')) || 'pcs',
      reorder_level: reorder,
      unit_cost: cost,
    })
    .select('id')
    .single();
  if (error || !item) fail(back, error?.code === '23505' ? 'An item with this name already exists.' : error?.message || 'Could not add the item.');

  if (opening > 0) {
    const { error: moveError } = await supabase.from('inventory_moves').insert({
      item_id: item!.id, kind: 'Stock In', qty_change: opening, reason: 'Opening stock',
    });
    if (moveError) fail(`/inventory/${item!.id}`, 'Item added, but opening stock failed: ' + moveError.message);
  }
  refresh();
  redirect(`/inventory/${item!.id}`);
}

export async function updateItem(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/inventory/${id}`;
  const name = str(fd.get('name'));
  const reorder = whole(fd.get('reorder_level'));
  const cost = num(fd.get('unit_cost'));
  if (!name) fail(back, 'Enter the item name.');
  if (!Number.isSafeInteger(reorder)) fail(back, 'Reorder level must be a whole number.');
  if (reorder < 0 || cost < 0) fail(back, 'Reorder level and cost cannot be negative.');

  const supabase = await createClient();
  const { error } = await supabase
    .from('inventory_items')
    .update({
      name,
      category: str(fd.get('category')) || 'Other',
      unit: str(fd.get('unit')) || 'pcs',
      reorder_level: reorder,
      unit_cost: cost,
      active: fd.get('active') === 'on',
    })
    .eq('id', id);
  if (error) fail(back, error.code === '23505' ? 'Another item already has this name.' : error.message);
  refresh(id);
  redirect(`${back}?ok=${encodeURIComponent('Item updated.')}`);
}

export async function setItemActive(fd: FormData) {
  const id = str(fd.get('id'));
  const activeValue = str(fd.get('active'));
  const back = '/inventory';
  if (!id || !['true', 'false'].includes(activeValue)) fail(back, 'Choose a valid inventory item action.');

  const active = activeValue === 'true';
  const supabase = await createClient();
  const { data: item, error } = await supabase
    .from('inventory_items')
    .update({ active })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) fail(back, error.message);
  if (!item) fail(back, 'The item was not found or you do not have permission to change it.');

  refresh(id);
  redirect(`/inventory?f=${active ? 'all' : 'inactive'}&ok=${encodeURIComponent(active ? 'Item restored to active stock.' : 'Item removed from active stock. Its movement history is preserved.')}`);
}

export async function recordMove(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/inventory/${id}`;
  const kind = str(fd.get('kind'));
  const qty = stockQuantity(fd.get('qty'));
  const reason = str(fd.get('reason'));
  if (!STOCK_KINDS.includes(kind)) fail(back, 'Choose the type of movement.');
  if (!Number.isFinite(qty)) fail(back, 'Stock quantity must have no more than 4 decimal places.');
  if (qty <= 0) fail(back, 'Enter a quantity above 0.');
  if (kind === 'Adjustment' && !reason) fail(back, 'Say why you are adjusting the stock (for example, recount).');

  const supabase = await createClient();

  let jobOrderId: string | null = null;
  const joNo = str(fd.get('jo_number'));
  if (joNo) {
    const { data: jo, error: joError } = await supabase
      .from('job_orders')
      .select('id')
      .eq('jo_number', joNo)
      .maybeSingle();
    if (joError) fail(back, `Could not verify Job Order: ${joError.message}`);
    if (!jo) fail(back, `Job Order ${joNo} was not found.`);
    jobOrderId = jo!.id;
  }

  const decrease = kind === 'Stock Out' || (kind === 'Adjustment' && str(fd.get('direction')) === 'decrease');
  const { error } = await supabase.from('inventory_moves').insert({
    item_id: id,
    kind,
    qty_change: decrease ? -qty : qty,
    reason: reason || null,
    job_order_id: jobOrderId,
  });
  if (error) fail(back, error.message);
  refresh(id);
  redirect(`${back}?ok=${encodeURIComponent('Stock updated.')}`);
}

export type IssueMaterialActionState = { error?: string; success?: string };

export async function issueMaterialToJob(
  _previousState: IssueMaterialActionState,
  fd: FormData,
): Promise<IssueMaterialActionState> {
  const jobOrderId = str(fd.get('job_order_id'));
  const itemId = str(fd.get('item_id'));
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobOrderId)) {
    return { error: 'Choose a valid Job Order.' };
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)) {
    return { error: 'Choose a valid inventory item.' };
  }

  const profile = await getProfile();
  if (!STOCK_ROLES.includes(profile.role)) return { error: 'You do not have permission to issue stock.' };

  const qty = stockQuantity(fd.get('qty'));
  if (!Number.isFinite(qty) || qty <= 0) return { error: 'Enter a quantity above 0 with no more than 4 decimal places.' };
  const reason = str(fd.get('reason'));
  if (reason.length > 250) return { error: 'The note must be 250 characters or fewer.' };

  const timeout = AbortSignal.timeout(20_000);
  const timeoutMessage = 'The request timed out. Refresh this Job Order and check its material history before trying again; the movement may already have been saved.';

  try {
    const supabase = await raceTimeout(createClient(), timeout);
    const [{ data: jobOrder, error: jobOrderError }, { data: item, error: itemError }] = await raceTimeout(
      Promise.all([
        supabase.from('job_orders').select('id, branch_id, status').eq('id', jobOrderId).abortSignal(timeout).maybeSingle(),
        supabase.from('inventory_items').select('id, branch_id, active').eq('id', itemId).abortSignal(timeout).maybeSingle(),
      ]),
      timeout,
    );
    if (jobOrderError) return { error: timeout.aborted ? timeoutMessage : jobOrderError.message };
    if (!jobOrder) return { error: 'The Job Order was not found or is outside your branch.' };
    if (['Completed', 'Cancelled'].includes(jobOrder.status)) {
      return { error: 'Materials cannot be issued to a completed or cancelled Job Order.' };
    }
    if (itemError) return { error: timeout.aborted ? timeoutMessage : itemError.message };
    if (!item || !item.active) return { error: 'The inventory item is unavailable or retired.' };
    if (item.branch_id !== jobOrder.branch_id) {
      return { error: 'Choose an inventory item from the Job Order branch.' };
    }

    const { error } = await raceTimeout(
      supabase.from('inventory_moves').insert({
        item_id: itemId,
        kind: 'Stock Out',
        qty_change: -qty,
        reason: reason || 'Production use',
        job_order_id: jobOrderId,
      }).abortSignal(timeout),
      timeout,
    );
    if (error) return { error: timeout.aborted ? timeoutMessage : error.message };
    revalidatePath('/inventory');
    revalidatePath('/');
    revalidatePath('/production');
    return { success: 'Material issued to this Job Order and stock updated.' };
  } catch (error) {
    if (timeout.aborted) return { error: timeoutMessage };
    return { error: error instanceof Error ? error.message : 'Could not issue material.' };
  }
}
