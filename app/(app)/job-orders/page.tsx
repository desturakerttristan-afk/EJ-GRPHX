import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso, dateFmt, SELL_ROLES } from '@/lib/format';

const FILTERS: [string, string][] = [
  ['all', 'All'], ['unpaid', 'Unpaid Job Orders'], ['paid', 'Paid Job Orders'],
  ['pending', 'Pending'], ['production', 'In Production'], ['completed', 'Completed'],
];

export default async function JobOrders({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const { f = 'all', q } = await searchParams;
  const [supabase, profile] = await Promise.all([createClient(), getProfile()]);
  if (profile.role === 'inventory') redirect('/inventory');
  const canCreate = SELL_ROLES.includes(profile.role);
  const canEdit = SELL_ROLES.includes(profile.role);

  let query = supabase
    .from('job_orders')
    .select('id, jo_number, order_date, deadline, total_amount, balance, payment_status, status, customers(name)')
    .order('created_at', { ascending: false })
    .limit(200);

  if (f === 'unpaid') query = query.neq('payment_status', 'Paid').neq('status', 'Cancelled');
  if (f === 'paid') query = query.eq('payment_status', 'Paid');
  if (f === 'pending') query = query.in('status', ['Pending', 'Awaiting Downpayment']);
  if (f === 'production') query = query.in('status', ['Design Preparation', 'For Approval', 'Approved', 'In Production', 'Quality Control']);
  if (f === 'completed') query = query.eq('status', 'Completed');

  const term = (q || '').replace(/[,()%*]/g, ' ').trim();
  if (term) {
    const { data: matches } = await supabase.from('customers').select('id').ilike('name', `%${term}%`).limit(100);
    const ids = (matches || []).map((m) => m.id);
    query = query.or(`jo_number.ilike.%${term}%${ids.length ? `,customer_id.in.(${ids.join(',')})` : ''}`);
  }

  const { data: orders } = await query;

  return (
    <>
      <h1>Job Orders</h1>
      <form className="row" method="get">
        <input type="hidden" name="f" value={f} />
        <div className="grow"><input name="q" defaultValue={q || ''} placeholder="Search customer name or Job Order number" /></div>
        <button className="btn secondary" type="submit">Search</button>
        {canCreate && <Link className="btn" href="/job-orders/new">New Job Order</Link>}
      </form>
      <div className="row chips">
        {FILTERS.map(([key, label]) => (
          <Link key={key} className={f === key ? 'on' : ''} href={`/job-orders?f=${key}${term ? `&q=${encodeURIComponent(term)}` : ''}`}>{label}</Link>
        ))}
      </div>
      <div className="card">
        <table>
          <thead>
            <tr><th>Job Order</th><th>Date</th><th>Customer</th><th>Status</th><th>Payment</th><th>Deadline</th><th className="num">Total</th><th className="num">Balance</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {(orders || []).map((o: any) => (
              <tr key={o.id}>
                <td><Link href={`/job-orders/${o.id}`}>{o.jo_number}</Link></td>
                <td>{dateFmt(o.order_date)}</td>
                <td>{o.customers?.name}</td>
                <td>{o.status}</td>
                <td><span className={`badge ${o.payment_status}`}>{o.payment_status}</span></td>
                <td>{dateFmt(o.deadline)}</td>
                <td className="num">{peso(o.total_amount)}</td>
                <td className="num">{peso(o.balance)}</td>
                <td>
                  <div className="row">
                    <Link className="btn small secondary" href={`/job-orders/${o.id}`}>View</Link>
                    {canEdit && <Link className="btn small" href={`/job-orders/${o.id}/edit`}>Edit</Link>}
                  </div>
                </td>
              </tr>
            ))}
            {!orders?.length && <tr><td colSpan={9} className="muted">No job orders found.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
