import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { dateTimeFmt, peso, SELL_ROLES } from '@/lib/format';

const PAYMENT_FIELDS = 'id, receipt_no, paid_at, amount, method, reference, remarks, job_orders(id, jo_number, customers(name))';

export default async function PaymentSearch({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect('/');

  const term = q.trim().slice(0, 100);
  let rows: any[] = [];

  if (term.length >= 2) {
    const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const supabase = await createClient();
    const [receiptMatches, referenceMatches, orderMatches, nameMatches, customerNoMatches] = await Promise.all([
      supabase.from('payments').select(PAYMENT_FIELDS).ilike('receipt_no', pattern).order('paid_at', { ascending: false }).limit(100),
      supabase.from('payments').select(PAYMENT_FIELDS).ilike('reference', pattern).order('paid_at', { ascending: false }).limit(100),
      supabase.from('job_orders').select('id').ilike('jo_number', pattern).limit(100),
      supabase.from('customers').select('id').ilike('name', pattern).limit(100),
      supabase.from('customers').select('id').ilike('customer_no', pattern).limit(100),
    ]);

    const failed = [receiptMatches, referenceMatches, orderMatches, nameMatches, customerNoMatches]
      .find((result) => result.error);
    if (failed?.error) throw new Error(`Could not search payments: ${failed.error.message}`);

    const customerIds = [...new Set([...(nameMatches.data || []), ...(customerNoMatches.data || [])].map((customer) => customer.id))];
    let customerOrders: { id: string }[] = [];
    if (customerIds.length) {
      const { data, error } = await supabase.from('job_orders').select('id').in('customer_id', customerIds).limit(500);
      if (error) throw new Error(`Could not find customer orders: ${error.message}`);
      customerOrders = data || [];
    }

    const orderIds = [...new Set([...(orderMatches.data || []), ...customerOrders].map((order) => order.id))];
    let relatedPayments: any[] = [];
    if (orderIds.length) {
      const { data, error } = await supabase.from('payments')
        .select(PAYMENT_FIELDS)
        .in('job_order_id', orderIds)
        .order('paid_at', { ascending: false })
        .limit(200);
      if (error) throw new Error(`Could not load matching payments: ${error.message}`);
      relatedPayments = data || [];
    }

    rows = [...new Map([
      ...(receiptMatches.data || []),
      ...(referenceMatches.data || []),
      ...relatedPayments,
    ].map((payment: any) => [payment.id, payment])).values()]
      .sort((a: any, b: any) => new Date(b.paid_at).getTime() - new Date(a.paid_at).getTime())
      .slice(0, 200);
  }

  return (
    <>
      <h1>Payment search</h1>
      <p className="muted">Search by receipt, Job Order, reference, or customer.</p>
      <form className="row" method="get">
        <div className="grow">
          <label htmlFor="payment-search">Search payments</label>
          <input id="payment-search" name="q" defaultValue={term} maxLength={100} placeholder="e.g. OR-000123, JO-2026-00001, customer name" />
        </div>
        <button className="btn" type="submit" style={{ alignSelf: 'flex-end' }}>Search</button>
      </form>

      <div className="card">
        {!term && <p className="muted">Enter at least 2 characters to search.</p>}
        {term.length === 1 && <p className="muted">Enter one more character to search.</p>}
        {term.length >= 2 && (
          <>
            <p className="muted">{rows.length} matching payment{rows.length === 1 ? '' : 's'} (up to 200 shown).</p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Receipt</th><th>Date</th><th>Customer / Job Order</th><th>Method / Reference</th><th className="num">Amount</th><th>Action</th></tr></thead>
                <tbody>
                  {rows.map((payment: any) => (
                    <tr key={payment.id}>
                      <td><Link href={`/receipts/${payment.id}`}>{payment.receipt_no}</Link></td>
                      <td>{dateTimeFmt(payment.paid_at)}</td>
                      <td>
                        {payment.job_orders?.customers?.name || '—'}
                        {payment.job_orders?.jo_number && <div className="muted"><Link href={`/job-orders/${payment.job_orders.id}`}>{payment.job_orders.jo_number}</Link></div>}
                      </td>
                      <td>{payment.method}{payment.reference ? ` · ${payment.reference}` : ''}</td>
                      <td className="num">{peso(payment.amount)}</td>
                      <td><Link className="btn small secondary" href={`/receipts/${payment.id}`}>Receipt</Link></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={6} className="muted">No matching payments found.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </>
  );
}
