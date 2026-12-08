import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso } from '@/lib/format';

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);
  if (profile.role === 'inventory') redirect('/inventory');

  let query = supabase.from('customers').select('id, customer_no, name, organization, contact_number, category').order('created_at', { ascending: false }).limit(200);
  const term = (q || '').replace(/[,()%*]/g, ' ').trim();
  if (term) query = query.or(`name.ilike.%${term}%,customer_no.ilike.%${term}%,organization.ilike.%${term}%,contact_number.ilike.%${term}%`);
  const { data: customers } = await query;

  // Outstanding balance per customer (RLS limits this to the user's branch).
  const ids = (customers || []).map((c) => c.id);
  const { data: orders } = ids.length
    ? await supabase.from('job_orders').select('customer_id, balance').in('customer_id', ids).gt('balance', 0).neq('status', 'Cancelled')
    : { data: [] as any[] };
  const owed: Record<string, number> = {};
  (orders || []).forEach((o: any) => { owed[o.customer_id] = (owed[o.customer_id] || 0) + Number(o.balance); });

  return (
    <>
      <h1>Customers</h1>
      <form className="row" method="get">
        <div className="grow"><input name="q" defaultValue={q || ''} placeholder="Search name, ID, organization or number" /></div>
        <button className="btn secondary" type="submit">Search</button>
        {profile.role !== 'production' && <Link className="btn" href="/customers/new">Add Customer</Link>}
      </form>
      <div className="card">
        <table>
          <thead>
            <tr><th>ID</th><th>Name</th><th>Organization</th><th>Contact</th><th>Category</th><th className="num">Balance</th><th>Orders</th></tr>
          </thead>
          <tbody>
            {(customers || []).map((c) => (
              <tr key={c.id}>
                <td>{c.customer_no}</td>
                <td><Link href={`/customers/${c.id}`}>{c.name}</Link></td>
                <td>{c.organization || '—'}</td>
                <td>{c.contact_number || '—'}</td>
                <td>{c.category}</td>
                <td className="num">{peso(owed[c.id] || 0)}</td>
                <td><Link className="btn secondary small" href={`/customers/${c.id}`}>View orders</Link></td>
              </tr>
            ))}
            {!customers?.length && <tr><td colSpan={7} className="muted">No customers found.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
