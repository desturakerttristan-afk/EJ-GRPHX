'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { raceTimeout } from '@/lib/supabase/action-timeout';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { fail, DEPARTMENTS, STATUSES, METHODS, SELL_ROLES, isYmd, MAX_JOB_ORDER_LINES, MAX_PRODUCT_CATEGORIES } from '@/lib/format';
import { encodeItemBreakdownDescription, parseItemBreakdownFormValue } from '@/lib/item-breakdown';

const MAX_LINES = MAX_JOB_ORDER_LINES;
const UNIT_PRICE_PATTERN = /^\d{1,10}(?:\.\d{1,6})?$/;
const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();

export type CreateJobOrderState = { error?: string };

export async function createJobOrder(_previousState: CreateJobOrderState, fd: FormData): Promise<CreateJobOrderState> {
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) return { error: 'Only admins, managers, or cashiers can create Job Orders.' };
  const supabase = await createClient();

  // Customer is chosen from the CRM list: the value looks like "C-00001 | Name".
  const customerNo = str(fd.get('customer')).split('|')[0].trim();
  const { data: customer, error: customerError } = await supabase.from('customers').select('id').eq('customer_no', customerNo).maybeSingle();
  if (customerError) return { error: `Could not verify the customer: ${customerError.message}` };
  if (!customer) return { error: 'Pick an existing customer from the list. Add the customer first if they are new.' };
  const organizationName = str(fd.get('organization_name'));
  if (organizationName.length > 200) return { error: 'Team/Organization name must be 200 characters or fewer.' };

  const lineCount = Number(str(fd.get('product_line_count')));
  if (!Number.isSafeInteger(lineCount) || lineCount < 0 || lineCount > MAX_LINES) {
    return { error: 'The product list changed. Reload the page and try again.' };
  }
  const { data: productCategories, error: productCategoriesError } = await supabase
    .from('product_categories')
    .select('name')
    .eq('branch_id', profile.branch_id)
    .eq('active', true)
    .order('name')
    .limit(MAX_PRODUCT_CATEGORIES);
  if (productCategoriesError) return { error: `Could not load product categories: ${productCategoriesError.message}` };
  if (!productCategories?.length) return { error: 'No product categories are configured. Ask the admin to add products in Settings.' };
  if (!lineCount) return { error: 'Select at least one product to add an order line.' };
  if (lineCount > productCategories.length) return { error: 'The product list changed. Reload the page and try again.' };
  const productByName = new Map((productCategories || []).map(({ name }) => [name.toLowerCase(), name]));
  const usedProducts = new Set<string>();

  const lines: {
    product_category: string;
    description: string | null;
    quantity: number;
    unit_price: number;
    line_total_cents: number;
  }[] = [];
  for (let i = 0; i < lineCount; i++) {
    const product = str(fd.get(`product_${i}`));
    const quantityValue = str(fd.get(`qty_${i}`));
    const priceValue = str(fd.get(`price_${i}`));
    if (!product && !quantityValue && !priceValue) continue;

    const qty = Number(quantityValue);
    const unitPriceInput = Number(priceValue);
    if (
      !product ||
      !Number.isSafeInteger(qty) ||
      qty <= 0 ||
      !priceValue ||
      !UNIT_PRICE_PATTERN.test(priceValue) ||
      !Number.isFinite(unitPriceInput) ||
      unitPriceInput < 0
    ) {
      return { error: `Line ${i + 1}: enter a product, a whole quantity above 0 and a valid unit price.` };
    }
    const productCategory = productByName.get(product.toLowerCase());
    if (!productCategory) return { error: `Line ${i + 1}: choose a product category configured in Settings.` };
    if (usedProducts.has(productCategory)) return { error: `Line ${i + 1}: each product category can only be added once.` };
    usedProducts.add(productCategory);
    const lineTotalCents = Math.round(qty * unitPriceInput * 100);
    if (!Number.isSafeInteger(lineTotalCents)) {
      return { error: `Line ${i + 1}: the quantity and unit price are too large.` };
    }
    const notes = str(fd.get(`desc_${i}`));
    lines.push({
      product_category: productCategory,
      description: notes || null,
      quantity: qty,
      unit_price: unitPriceInput,
      line_total_cents: lineTotalCents,
    });
  }
  if (!lines.length) return { error: 'Add at least one product line.' };

  const subtotal = lines.reduce((total, line) => total + line.line_total_cents, 0) / 100;
  const discount = num(fd.get('discount'));
  const down = num(fd.get('downpayment'));
  if (discount < 0 || discount > subtotal) return { error: 'Discount cannot be negative or more than the subtotal.' };
  const total = subtotal - discount;
  if (down < 0 || down > total) return { error: 'Downpayment cannot exceed the order total. Adjust the downpayment or product prices.' };

  const staff: Record<string, string> = {};
  DEPARTMENTS.forEach((d) => {
    const v = str(fd.get(`staff_${d}`));
    if (v) staff[d] = v;
  });

  const { data: jo, error } = await supabase
    .from('job_orders')
    .insert({
      customer_id: customer!.id,
      order_date: str(fd.get('order_date')) || undefined,
      organization_name: organizationName || null,
      discount,
      deadline: str(fd.get('deadline')) || null,
      assigned_staff: staff,
      production_notes: str(fd.get('production_notes')) || null,
      status: down > 0 ? 'Confirmed' : 'Pending',
    })
    .select('id, jo_number')
    .single();
  if (error || !jo) return { error: error?.message || 'Could not create the job order.' };

  const { error: itemsError } = await supabase.from('job_order_items').insert(lines.map((line) => ({
    job_order_id: jo!.id,
    product_category: line.product_category,
    description: line.description,
    quantity: line.quantity,
    unit_price: line.unit_price,
  })));
  if (itemsError) {
    const { error: rollbackError } = await supabase.from('job_orders').delete().eq('id', jo!.id);
    if (rollbackError) {
      revalidatePath('/job-orders');
      return {
        error: `Could not save the products: ${itemsError.message}. Job Order ${jo!.jo_number} may remain without products; verify it in Job Orders before retrying.`,
      };
    }
    return { error: itemsError.message };
  }

  if (down > 0) {
    const method = METHODS.includes(str(fd.get('method'))) ? str(fd.get('method')) : 'Cash';
    const { error: payError } = await supabase.from('payments').insert({
      job_order_id: jo!.id,
      amount: down,
      method,
      reference: str(fd.get('reference')) || null,
      remarks: 'Downpayment',
    });
    if (payError) fail(`/job-orders/${jo!.id}`, 'Job order saved, but the downpayment failed: ' + payError.message);
  }

  const { error: costingError } = await supabase.rpc('snapshot_job_order_material_costs', { jo: jo!.id });
  revalidatePath('/job-orders');
  if (costingError) {
    redirect(`/job-orders/${jo!.id}?error=${encodeURIComponent(`Job Order saved, but automatic material costing could not be captured: ${costingError.message}`)}`);
  }
  redirect(`/job-orders/${jo!.id}`);
}

export async function editJobOrder(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/job-orders/${id}/edit`;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) fail(`/job-orders/${id}`, 'Only admins, managers, or cashiers can edit Job Orders.');
  const orderDate = str(fd.get('order_date'));
  const deadlineValue = str(fd.get('deadline'));
  const organizationName = str(fd.get('organization_name'));
  const discountValue = str(fd.get('discount'));
  const discount = discountValue ? Number(discountValue) : 0;

  if (!isYmd(orderDate)) fail(back, 'Choose a valid order date.');
  if (deadlineValue && !isYmd(deadlineValue)) fail(back, 'Choose a valid production deadline.');
  if (organizationName && organizationName.length > 200) fail(back, 'Team/Organization name must be 200 characters or fewer.');
  if (!Number.isFinite(discount) || discount < 0) fail(back, 'Discount must be a nonnegative amount.');

  const lines: {
    item_id: string | null;
    product_category: string;
    description: string | null;
    quantity: number;
    unit_price: number;
  }[] = [];
  for (let i = 0; i < MAX_LINES; i++) {
    const itemId = str(fd.get(`item_id_${i}`));
    const product = str(fd.get(`product_${i}`));
    const notes = str(fd.get(`desc_${i}`));
    const breakdown = parseItemBreakdownFormValue(fd.get(`breakdown_${i}`));
    const quantityValue = str(fd.get(`qty_${i}`));
    const priceValue = str(fd.get(`price_${i}`));
    if (!product && !notes && !quantityValue && !priceValue) continue;

    const quantity = Number(quantityValue);
    const unitPriceInput = Number(priceValue);
    if (
      !product ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      !priceValue ||
      !UNIT_PRICE_PATTERN.test(priceValue) ||
      !Number.isFinite(unitPriceInput) ||
      unitPriceInput < 0
    ) {
      fail(back, `Line ${i + 1}: enter a product, a whole quantity above 0 and a valid unit price.`);
    }
    if (breakdown && 'error' in breakdown) fail(back, `Line ${i + 1}: ${breakdown.error}`);
    lines.push({
      item_id: itemId || null,
      product_category: product,
      description: breakdown && !('error' in breakdown)
        ? encodeItemBreakdownDescription(breakdown.entries, notes)
        : notes || null,
      quantity,
      unit_price: unitPriceInput,
    });
  }
  if (!lines.length) fail(back, 'Add at least one product line.');

  const subtotal = lines.reduce((total, line) => total + Math.round(line.quantity * line.unit_price * 100) / 100, 0);
  if (discount > subtotal) fail(back, 'Discount cannot be more than the subtotal.');

  const staff: Record<string, string> = {};
  DEPARTMENTS.forEach((department) => {
    const name = str(fd.get(`staff_${department}`));
    if (name) staff[department] = name;
  });

  const supabase = await createClient();
  const [activeCategoriesResult, existingItemsResult] = await Promise.all([
    supabase.from('product_categories')
      .select('name')
      .eq('branch_id', profile.branch_id)
      .eq('active', true),
    supabase.from('job_order_items')
      .select('product_category')
      .eq('job_order_id', id),
  ]);
  if (activeCategoriesResult.error) {
    fail(back, `Could not load product categories: ${activeCategoriesResult.error.message}`);
  }
  if (existingItemsResult.error) {
    fail(back, `Could not verify existing products: ${existingItemsResult.error.message}`);
  }
  const allowedProductCategories = new Set([
    ...(activeCategoriesResult.data || []).map(({ name }) => name.toLowerCase()),
    ...(existingItemsResult.data || []).map(({ product_category }) => product_category.toLowerCase()),
  ]);
  const unconfiguredLine = lines.find((line) => !allowedProductCategories.has(line.product_category.toLowerCase()));
  if (unconfiguredLine) fail(back, `Add "${unconfiguredLine.product_category}" in Settings before using it on a Job Order.`);

  const { data: customerId, error } = await supabase.rpc('edit_job_order', {
    p_jo: id,
    p_order_date: orderDate,
    p_deadline: deadlineValue || null,
    p_discount: discount,
    p_assigned_staff: staff,
    p_production_notes: str(fd.get('production_notes')) || null,
    p_items: lines,
  });
  if (error || !customerId) fail(back, error?.message || 'Could not update the Job Order.');

  const { error: organizationError } = await supabase
    .from('job_orders')
    .update({ organization_name: organizationName || null })
    .eq('id', id);
  if (organizationError) fail(back, `Job Order was updated, but the Team/Organization name could not be saved: ${organizationError.message}`);

  revalidatePath('/customers');
  revalidatePath(`/customers/${customerId}`);
  revalidatePath('/job-orders');
  revalidatePath(`/job-orders/${id}`);
  revalidatePath(`/production/${id}`);
  revalidatePath('/production');
  revalidatePath('/production/schedule');
  revalidatePath('/calendar');
  redirect(`/job-orders/${id}?ok=${encodeURIComponent('Job Order updated.')}`);
}

export async function changeStatus(fd: FormData) {
  const id = str(fd.get('id'));
  const status = str(fd.get('status'));
  const back = `/job-orders/${id}`;
  const profile = await getProfile();
  if (!MANAGER_ROLES.includes(profile.role)) fail(back, 'Only admins or managers can change Job Order status.');
  if (!STATUSES.includes(status)) fail(back, 'Unknown status.');
  if (status === 'Partially Delivered' || status === 'Completed') {
    fail(back, 'Use the production delivery form to record delivered quantities and close the order.');
  }
  const timeout = AbortSignal.timeout(20_000);
  const timeoutMessage = 'Status update timed out. Refresh this Job Order and verify its current status before trying again; it may already have been updated.';
  let errorMessage: string | undefined;
  try {
    const supabase = await raceTimeout(createClient(), timeout);
    const { error } = await raceTimeout(
      supabase.from('job_orders').update({ status }).eq('id', id).abortSignal(timeout),
      timeout,
    );
    if (error) errorMessage = timeout.aborted ? timeoutMessage : error.message;
  } catch (error) {
    errorMessage = timeout.aborted
      ? timeoutMessage
      : error instanceof Error ? error.message : 'Could not update Job Order status.';
  }
  if (errorMessage) fail(back, errorMessage);
  redirect(back);
}

export async function addPayment(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/job-orders/${id}`;
  const amount = num(fd.get('amount'));
  const method = str(fd.get('method'));
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) fail(back, 'You do not have permission to record payments.');
  const supabase = await createClient();

  if (amount <= 0) fail(back, 'Enter an amount above 0.');
  if (!METHODS.includes(method)) fail(back, 'Choose a payment method.');

  const { data: jo, error: joError } = await supabase
    .from('job_orders')
    .select('balance, status')
    .eq('id', id)
    .maybeSingle();
  if (joError) fail(back, `Could not load Job Order: ${joError.message}`);
  if (!jo) fail(back, 'Job order not found.');
  if (jo!.status === 'Cancelled') fail(back, 'This job order is cancelled.');
  if (amount > Number(jo!.balance)) fail(back, 'Amount is more than the remaining balance.');

  const { data: pay, error } = await supabase
    .from('payments')
    .insert({
      job_order_id: id,
      amount,
      method,
      reference: str(fd.get('reference')) || null,
      remarks: str(fd.get('remarks')) || null,
    })
    .select('id')
    .single();
  if (error || !pay) fail(back, error?.message || 'Could not record the payment.');

  if (['Pending', 'Awaiting Downpayment'].includes(jo!.status)) {
    const { error: statusError } = await supabase
      .from('job_orders')
      .update({ status: 'Confirmed' })
      .eq('id', id);
    if (statusError) {
      fail(
        back,
        `Payment was recorded, but Job Order confirmation failed: ${statusError.message}. Do not record the payment again; verify the order status first.`,
      );
    }
  }

  revalidatePath(back);
  redirect(`/receipts/${pay!.id}`);
}
