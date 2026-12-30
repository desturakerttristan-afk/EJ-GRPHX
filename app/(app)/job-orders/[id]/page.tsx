import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES, PRODUCTION_ROLES } from '@/lib/auth';
import { peso, dateFmt, dateTimeFmt, STATUSES, METHODS, SELL_ROLES, STOCK_ROLES, stockQty, wholeQty, displayStaffAssignment } from '@/lib/format';
import { changeStatus, addPayment } from '../actions';
import AttachmentPanel from '../../attachments/AttachmentPanel';
import IssueMaterialForm from './IssueMaterialForm';
import SubmitButton from '@/app/SubmitButton';
import { formatItemDescription } from '@/lib/item-breakdown';

export default async function JobOrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);

  const { data: jo, error: joError } = await supabase
    .from('job_orders')
    .select('*, customers(id, name, customer_no, contact_number), profiles(full_name)')
    .eq('id', id)
    .maybeSingle();
  if (joError) throw new Error(`Could not load Job Order: ${joError.message}`);
  if (!jo) notFound();

  const canIssueStock = STOCK_ROLES.includes(profile.role);
  const [
    { data: items, error: itemsError },
    { data: history, error: historyError },
    { data: payments, error: paymentsError },
    { data: attachments, error: attachmentsError },
    { data: materialMoves, error: materialMovesError },
    stockItemsResult,
  ] = await Promise.all([
    supabase.from('job_order_items').select('*').eq('job_order_id', id),
    supabase.from('job_order_status_history').select('status, changed_at, profiles(full_name)').eq('job_order_id', id).order('changed_at', { ascending: false }),
    supabase.from('payments').select('id, receipt_no, amount, method, reference, paid_at, profiles(full_name)').eq('job_order_id', id).order('paid_at', { ascending: false }),
    supabase.from('record_attachments').select('id, file_name, mime_type, size_bytes, created_at, profiles(full_name)').eq('job_order_id', id).order('created_at', { ascending: false }),
    supabase.from('inventory_moves')
      .select('id, qty_change, reason, created_at, inventory_items(name, unit), profiles(full_name)')
      .eq('job_order_id', id)
      .lt('qty_change', 0)
      .order('created_at', { ascending: false }),
    canIssueStock
      ? supabase.from('inventory_items')
        .select('id, name, unit, stock_qty')
        .eq('branch_id', jo.branch_id)
        .eq('active', true)
        .gt('stock_qty', 0)
        .order('name')
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (itemsError) throw new Error(`Could not load Job Order items: ${itemsError.message}`);
  if (historyError) throw new Error(`Could not load Job Order status history: ${historyError.message}`);
  if (paymentsError) throw new Error(`Could not load Job Order payments: ${paymentsError.message}`);
  if (attachmentsError) throw new Error(`Could not load Job Order attachments: ${attachmentsError.message}`);
  if (materialMovesError) throw new Error(`Could not load materials issued to this Job Order: ${materialMovesError.message}`);
  if (stockItemsResult.error) throw new Error(`Could not load available stock: ${stockItemsResult.error.message}`);

  const customer: any = jo.customers;
  const preparedBy: any = jo.profiles;
  const staff = Object.entries((jo.assigned_staff || {}) as Record<string, string>);
  const stockItems = stockItemsResult.data || [];
  const isCashier = profile.role === 'cashier';
  const canPay = SELL_ROLES.includes(profile.role) && jo.status !== 'Cancelled' && Number(jo.balance) > 0;
  const statusOptions = STATUSES.filter((status) =>
    !['Partially Delivered', 'Completed'].includes(status) || status === jo.status,
  );

  return (
    <>
      <div className="job-order-heading">
        <h1>{jo.jo_number}</h1>
        <div className="job-order-heading-actions">
          <div className="job-order-status"><span>Payment</span><span className={`badge ${jo.payment_status}`}>{jo.payment_status}</span></div>
          <div className="job-order-status"><span>Order status</span><span className="badge">{jo.status}</span></div>
          <Link className="btn secondary" href={`/job-orders/${id}/print`}>Print Job Order</Link>
          {SELL_ROLES.includes(profile.role) && (
          <Link className="btn secondary" href={`/job-orders/${id}/edit`}>Edit</Link>
          )}
          <Link className="btn secondary" href={`/production/${id}`}>Production</Link>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}

      <div className="card">
        <dl className="job-order-summary">
          <div className="job-order-field">
            <dt>Customer</dt>
            <dd>
              {customer?.id
                ? <Link href={`/customers/${customer.id}`}>{customer.name}</Link>
                : customer?.name || 'Unknown customer'}
              {(customer?.customer_no || customer?.contact_number) && (
                <span className="job-order-detail-secondary">
                  {[customer.customer_no, customer.contact_number].filter(Boolean).join(' · ')}
                </span>
              )}
            </dd>
          </div>
          <div className="job-order-field"><dt>Order date</dt><dd>{dateFmt(jo.order_date)}</dd></div>
          <div className="job-order-field"><dt>Production deadline</dt><dd>{dateFmt(jo.deadline)}</dd></div>
          <div className="job-order-field"><dt>Team/Organization name</dt><dd>{jo.organization_name || '—'}</dd></div>
          {!isCashier && (
            <>
              <div className="job-order-field"><dt>Prepared by</dt><dd>{preparedBy?.full_name || '—'}</dd></div>
              <div className="job-order-field job-order-field-wide">
                <dt>Assigned staff</dt>
                <dd className="job-order-staff">
                  {staff.length
                    ? staff.map(([department, name]) => (
                      <span className="job-order-staff-chip" key={department}><b>{department}</b>{displayStaffAssignment(name)}</span>
                    ))
                    : <span className="muted">No staff assigned</span>}
                </dd>
              </div>
              {jo.production_notes && (
                <div className="job-order-field job-order-field-wide">
                  <dt>Production notes</dt>
                  <dd className="job-order-notes">{jo.production_notes}</dd>
                </div>
              )}
            </>
          )}
        </dl>
      </div>

      {!isCashier && (
        <AttachmentPanel
          attachments={attachments || []}
          recordId={id}
          recordType="job-order"
          canUpload={PRODUCTION_ROLES.includes(profile.role)}
        />
      )}

      <div className="card">
        <h2>{isCashier ? 'Payment summary' : 'Items'}</h2>
        <table className="job-order-items-table">
          {!isCashier && (
            <>
              <thead><tr><th>Product</th><th>Item details</th><th className="num">Product total</th></tr></thead>
              <tbody>
                {(items || []).map((it) => (
                  <tr key={it.id}>
                    <td>{it.product_category}</td><td style={{ whiteSpace: 'pre-line' }}>{formatItemDescription(it.description) || '—'}</td>
                    <td className="num">{peso(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
          <tfoot className="job-order-totals">
            <tr><th scope="row" colSpan={2}>Subtotal</th><td className="num">{peso(jo.subtotal)}</td></tr>
            <tr><th scope="row" colSpan={2}>Discount</th><td className="num">− {peso(jo.discount)}</td></tr>
            <tr className="job-order-total"><th scope="row" colSpan={2}>Total amount</th><td className="num">{peso(jo.total_amount)}</td></tr>
            <tr><th scope="row" colSpan={2}>Paid</th><td className="num">{peso(jo.amount_paid)}</td></tr>
            <tr className="job-order-balance"><th scope="row" colSpan={2}>Remaining balance</th><td className="num">{peso(jo.balance)}</td></tr>
          </tfoot>
        </table>
      </div>

      {!isCashier && (
        <div className="card">
          <h2>Materials issued to production</h2>
          <p className="muted">Recipe materials are deducted automatically when production starts. Issue only additional materials here.</p>
          <table>
            <thead><tr><th>Material</th><th className="num">Issued</th><th>Note</th><th>Date</th><th>Recorded by</th></tr></thead>
            <tbody>
              {(materialMoves || []).map((move: any) => (
                <tr key={move.id}>
                  <td>{move.inventory_items?.name || '—'}</td>
                  <td className="num">{stockQty(Math.abs(Number(move.qty_change)))} {move.inventory_items?.unit || ''}</td>
                  <td>{move.reason || 'Production use'}</td>
                  <td>{dateTimeFmt(move.created_at)}</td>
                  <td>{move.profiles?.full_name || '—'}</td>
                </tr>
              ))}
              {!materialMoves?.length && <tr><td colSpan={5} className="muted">No materials issued yet.</td></tr>}
            </tbody>
          </table>
          {canIssueStock && !['Completed', 'Cancelled'].includes(jo.status) && (
            <IssueMaterialForm
              jobOrderId={id}
              stockItems={stockItems.map((item) => ({
                id: item.id,
                label: `${item.name} — ${stockQty(item.stock_qty)} ${item.unit} available`,
              }))}
            />
          )}
        </div>
      )}

      {profile.role !== 'cashier' && (
        <div className="card">
          <h2>Status</h2>
          {!SELL_ROLES.includes(profile.role) ? (
            <p className="muted">Update production progress from the Production page.</p>
          ) : ['Partially Delivered', 'Completed', 'Cancelled'].includes(jo.status) ? (
            <p className="muted">Delivery records control partially delivered and completed statuses.</p>
          ) : (
            <form action={changeStatus} className="row">
              <input type="hidden" name="id" value={id} />
              <select name="status" defaultValue={jo.status} style={{ maxWidth: 260 }}>
                {statusOptions.map((s) => <option key={s}>{s}</option>)}
              </select>
              <SubmitButton className="btn secondary" pendingText="Updating…">Update status</SubmitButton>
            </form>
          )}
          <ul className="timeline">
            {(history || []).map((h: any, i) => (
              <li key={i}><b>{h.status}</b> <span className="muted">· {dateTimeFmt(h.changed_at)} · {h.profiles?.full_name || 'system'}</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h2>Payments</h2>
        <table>
          <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th>Recorded by</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {(payments || []).map((p: any) => (
              <tr key={p.id}>
                <td><Link href={`/receipts/${p.id}`}>{p.receipt_no}</Link></td>
                <td>{dateTimeFmt(p.paid_at)}</td><td>{p.method}</td><td>{p.reference || '—'}</td>
                <td>{p.profiles?.full_name || '—'}</td><td className="num">{peso(p.amount)}</td>
              </tr>
            ))}
            {!payments?.length && <tr><td colSpan={6} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>

        {canPay && (
          <form action={addPayment} style={{ marginTop: 16 }}>
            <input type="hidden" name="id" value={id} />
            <div className="form-grid">
              <div><label>Amount (max {peso(jo.balance)})</label><input name="amount" type="number" min="0.01" step="0.01" max={jo.balance} required /></div>
              <div><label>Method</label><select name="method">{METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
              <div><label>Reference no.</label><input name="reference" /></div>
              <div><label>Remarks</label><input name="remarks" /></div>
            </div>
            <p><SubmitButton pendingText="Recording payment…">Add payment and print receipt</SubmitButton></p>
          </form>
        )}
      </div>
    </>
  );
}
