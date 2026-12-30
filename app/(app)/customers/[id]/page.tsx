import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso, dateFmt, dateTimeFmt, SELL_ROLES } from '@/lib/format';

export default async function CustomerProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);
  const canManageCustomers = profile.role !== 'production';
  const canCreateOrders = SELL_ROLES.includes(profile.role);
  const canEditOrders = SELL_ROLES.includes(profile.role);

  const [{ data: c, error: customerError }, { data: orders, error: ordersError }] = await Promise.all([
    supabase.from('customers').select('*').eq('id', id).maybeSingle(),
    supabase
      .from('job_orders')
      .select('id, jo_number, order_date, total_amount, amount_paid, balance, payment_status, status')
      .eq('customer_id', id)
      .order('created_at', { ascending: false }),
  ]);
  if (customerError) throw new Error(`Could not load customer: ${customerError.message}`);
  if (!c) notFound();
  if (ordersError) throw new Error(`Could not load customer Job Order history: ${ordersError.message}`);

  const orderIds = (orders || []).map((o) => o.id);
  const { data: payments, error: paymentsError } = orderIds.length
    ? await supabase
        .from('payments')
        .select('id, receipt_no, amount, method, paid_at, job_orders(jo_number)')
        .in('job_order_id', orderIds)
        .order('paid_at', { ascending: false })
    : { data: [] as any[], error: null };
  if (paymentsError) throw new Error(`Could not load customer payment history: ${paymentsError.message}`);

  const live = (orders || []).filter((o) => o.status !== 'Cancelled');
  const totalPurchases = live.reduce((t, o) => t + Number(o.total_amount), 0);
  const outstanding = live.reduce((t, o) => t + Number(o.balance), 0);

  return (
    <>
      <div className="row">
        <h1 className="grow">{c.name}</h1>
        {canManageCustomers && <Link className="btn secondary" href={`/customers/${id}/edit`}>Edit</Link>}
        {canCreateOrders && <Link className="btn" href={`/job-orders/new?customer=${c.customer_no}`}>New Job Order</Link>}
      </div>

      <div className="grid">
        <div className="card kpi"><div className="label">Total purchases</div><div className="value">{peso(totalPurchases)}</div></div>
        <div className="card kpi"><div className="label">Outstanding balance</div><div className="value">{peso(outstanding)}</div></div>
        <div className="card kpi"><div className="label">Job orders</div><div className="value">{live.length}</div></div>
      </div>

      <div className="card">
        <h2>Details</h2>
        <table>
          <tbody>
            <tr><th>Customer ID</th><td>{c.customer_no}</td></tr>
            <tr><th>Organization</th><td>{c.organization || '—'}</td></tr>
            <tr><th>Category</th><td>{c.category}</td></tr>
            <tr><th>Contact</th><td>{c.contact_number || '—'}</td></tr>
            <tr><th>Email</th><td>{c.email || '—'}</td></tr>
            <tr><th>Facebook account</th><td>{c.facebook_account || '—'}</td></tr>
            <tr><th>Address</th><td>{c.address || '—'}</td></tr>
            <tr><th>Registered</th><td>{dateFmt(c.registration_date)}</td></tr>
            <tr><th>Notes</th><td>{c.notes || '—'}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Job order history</h2>
        <table>
          <thead><tr><th>Job Order</th><th>Date</th><th>Status</th><th>Payment</th><th className="num">Total</th><th className="num">Balance</th><th>Actions</th></tr></thead>
          <tbody>
            {(orders || []).map((o) => (
              <tr key={o.id}>
                <td><Link href={`/job-orders/${o.id}`}>{o.jo_number}</Link></td>
                <td>{dateFmt(o.order_date)}</td>
                <td>{o.status}</td>
                <td><span className={`badge ${o.payment_status}`}>{o.payment_status}</span></td>
                <td className="num">{peso(o.total_amount)}</td>
                <td className="num">{peso(o.balance)}</td>
                <td>
                  <Link className="btn secondary small" href={`/job-orders/${o.id}`}>View</Link>
                  {canEditOrders && (
                    <> <Link className="btn small" href={`/job-orders/${o.id}/edit`}>Edit</Link></>
                  )}
                </td>
              </tr>
            ))}
            {!orders?.length && <tr><td colSpan={7} className="muted">No job orders yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Payment history</h2>
        <table>
          <thead><tr><th>Receipt</th><th>Date</th><th>Job Order</th><th>Method</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {(payments || []).map((p: any) => (
              <tr key={p.id}>
                <td><Link href={`/receipts/${p.id}`}>{p.receipt_no}</Link></td>
                <td>{dateTimeFmt(p.paid_at)}</td>
                <td>{p.job_orders?.jo_number}</td>
                <td>{p.method}</td>
                <td className="num">{peso(p.amount)}</td>
              </tr>
            ))}
            {!payments?.length && <tr><td colSpan={5} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
