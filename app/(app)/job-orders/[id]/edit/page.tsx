import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { MAX_JOB_ORDER_LINES, MAX_PRODUCT_CATEGORIES, METHODS, peso, SELL_ROLES } from '@/lib/format';
import { addPayment, editJobOrder } from '../../actions';
import SubmitButton from '@/app/SubmitButton';
import EditProductLinesEditor from './EditProductLinesEditor';
import AttachmentPanel from '../../../attachments/AttachmentPanel';
import StaffAssignmentFields from '../../StaffAssignmentFields';

export default async function EditJobOrder({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect(`/job-orders/${id}`);

  const supabase = await createClient();
  const { data: order, error: orderError } = await supabase
    .from('job_orders')
    .select('id, jo_number, customer_id, order_date, deadline, organization_name, discount, amount_paid, balance, status, assigned_staff, production_notes, customers(name)')
    .eq('id', id)
    .maybeSingle();
  if (orderError) throw new Error(`Could not load Job Order: ${orderError.message}`);
  if (!order) notFound();

  const [itemsResult, attachmentsResult, productCategoriesResult, staffResult] = await Promise.all([
    supabase.from('job_order_items')
      .select('id, product_category, description, quantity, unit_price, job_order_delivery_items(quantity)')
      .eq('job_order_id', id)
      .order('product_category'),
    supabase.from('record_attachments')
      .select('id, file_name, mime_type, size_bytes, created_at, profiles(full_name)')
      .eq('job_order_id', id)
      .order('created_at', { ascending: false }),
    supabase.from('product_categories')
      .select('name')
      .eq('branch_id', profile.branch_id)
      .eq('active', true)
      .order('name')
      .limit(MAX_PRODUCT_CATEGORIES),
    supabase.from('profiles')
      .select('id, full_name')
      .eq('branch_id', profile.branch_id)
      .order('full_name'),
  ]);
  if (itemsResult.error) throw new Error(`Could not load Job Order items: ${itemsResult.error.message}`);
  if (attachmentsResult.error) throw new Error(`Could not load Job Order design files: ${attachmentsResult.error.message}`);
  if (productCategoriesResult.error) {
    throw new Error(`Could not load product categories. Confirm supabase/phase26.sql has been applied: ${productCategoriesResult.error.message}`);
  }
  if (staffResult.error) throw new Error(`Could not load staff accounts: ${staffResult.error.message}`);

  const customerName = (order.customers as { name?: string } | null)?.name || 'Customer';
  const staff = (order.assigned_staff || {}) as Record<string, string>;
  const items = (itemsResult.data || []).map((item) => ({
    ...item,
    delivered_quantity: (item.job_order_delivery_items || []).reduce((total, delivery) => total + Number(delivery.quantity), 0),
  }));
  const productCategories = Array.from(new Set([
    ...(productCategoriesResult.data || []).map(({ name }) => name),
    ...items.map(({ product_category }) => product_category),
  ]));

  return (
    <>
      <div className="row">
        <h1 className="grow">Edit {order.jo_number}</h1>
        <span className="badge">{order.status}</span>
        <Link className="btn secondary" href={`/customers/${order.customer_id}`}>View customer</Link>
        <Link className="btn secondary" href={`/job-orders/${id}`}>Cancel</Link>
      </div>
      <form action={editJobOrder}>
        {error && <div className="error">{error}</div>}
        <input type="hidden" name="id" value={id} />

        <div className="card">
          <h2>Customer and dates</h2>
          <p className="muted">{customerName} · Payments and delivery history stay recorded.</p>
          <div className="form-grid customer-dates-grid">
            <div><label>Order date</label><input name="order_date" type="date" defaultValue={order.order_date} required /></div>
            <div><label>Production deadline</label><input name="deadline" type="date" defaultValue={order.deadline || ''} /></div>
            <div><label>Team/Organization name</label><input name="organization_name" maxLength={200} defaultValue={order.organization_name || ''} /></div>
          </div>
        </div>

        <div className="card">
          <div className="section-heading">
            <div>
              <h2>Products</h2>
              <p className="muted">You can edit any Job Order. Keep product quantities at or above the amount already delivered.</p>
            </div>
            <span className="badge">{items.length} {items.length === 1 ? 'product' : 'products'}</span>
          </div>
          <EditProductLinesEditor
            items={items}
            maxLines={Math.max(MAX_JOB_ORDER_LINES, items.length, 1)}
            productCategories={productCategories}
          />
        </div>

        <div className="card">
          <h2>Discount and payment</h2>
          <div className="form-grid">
            <div><label>Discount (PHP)</label><input name="discount" type="number" min="0" step="0.01" defaultValue={order.discount} /></div>
            <div><label>Already paid</label><input value={peso(order.amount_paid)} disabled /></div>
            <div><label>Current balance</label><input value={peso(order.balance)} disabled /></div>
          </div>
          {order.status !== 'Cancelled' && Number(order.balance) > 0 && (
            <div className="form-grid" style={{ marginTop: 14 }}>
              <div>
                <label htmlFor="payment-amount">Record payment (up to {peso(order.balance)})</label>
                <input id="payment-amount" name="amount" type="number" min="0.01" max={order.balance} step="0.01" required />
              </div>
              <div>
                <label htmlFor="payment-method">Payment method</label>
                <select id="payment-method" name="method" defaultValue={METHODS[0]}>
                  {METHODS.map((method) => <option key={method}>{method}</option>)}
                </select>
              </div>
              <div><label htmlFor="payment-reference">Reference number</label><input id="payment-reference" name="reference" /></div>
              <div><label htmlFor="payment-remarks">Remarks</label><input id="payment-remarks" name="remarks" /></div>
              <div className="span-all">
                <SubmitButton formAction={addPayment} className="btn secondary" pendingText="Recording payment…">
                  Add payment and print receipt
                </SubmitButton>
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Production</h2>
          <div className="form-grid">
            <StaffAssignmentFields assignedStaff={staff} staffOptions={staffResult.data || []} />
            <div className="span-all">
              <label>Production notes</label>
              <textarea name="production_notes" defaultValue={order.production_notes || ''} />
            </div>
          </div>
        </div>

        <p className="muted">Payments are recorded as separate transactions and cannot be edited. The new total must cover the amount already paid.</p>
        <SubmitButton pendingText="Saving changes…">Save Job Order</SubmitButton>
      </form>
      <AttachmentPanel
        attachments={attachmentsResult.data || []}
        recordId={id}
        recordType="job-order"
        canUpload={MANAGER_ROLES.includes(profile.role)}
      />
    </>
  );
}
