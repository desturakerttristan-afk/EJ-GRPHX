import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { dateFmt, displayStaffAssignment, isDelayed } from '@/lib/format';

export default async function Schedule() {
  const profile = await getProfile();

  const supabase = await createClient();
  const { data: orders } = await supabase
    .from('job_orders')
    .select('id, jo_number, deadline, status, stage, assigned_staff, customers(name), job_order_items(quantity)')
    .neq('status', 'Cancelled')
    .order('deadline', { ascending: true, nullsFirst: false });

  const rows = (orders || []) as any[];

  // Group by assigned employee: name -> list of (department, job)
  const byPerson: Record<string, { dept: string; o: any }[]> = {};
  rows.forEach((o) => {
    Object.entries((o.assigned_staff || {}) as Record<string, string>).forEach(([dept, name]) => {
      const key = displayStaffAssignment(String(name).trim());
      if (!key) return;
      (byPerson[key] ||= []).push({ dept, o });
    });
  });
  const people = Object.keys(byPerson).sort((a, b) => a.localeCompare(b));

  return (
    <>
      <div className="row">
        <h1 className="grow">Production Schedule</h1>
        <Link className="btn secondary" href="/production">Board</Link>
      </div>

      <div className="card">
        <h2>By deadline</h2>
        <table>
          <thead><tr><th>Deadline</th><th>Job Order</th><th>Customer</th><th>Qty</th><th>Stage</th><th>Status</th><th>Assigned</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td>{dateFmt(o.deadline)} {isDelayed(o.deadline, o.status, o.stage) && <span className="badge Cancelled">Delayed</span>}</td>
                <td><Link href={`/production/${o.id}`}>{o.jo_number}</Link></td>
                <td>{o.customers?.name}</td>
                <td>{(o.job_order_items || []).reduce((t: number, i: any) => t + i.quantity, 0)}</td>
                <td>{o.stage}</td>
                <td>{o.status}</td>
                <td>{Object.entries((o.assigned_staff || {}) as Record<string, string>).map(([d, n]) => `${d}: ${displayStaffAssignment(n)}`).join(' · ') || '—'}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="muted">No open jobs.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>By assigned employee</h2>
        <table>
          <thead><tr><th>Employee</th><th>Open jobs</th></tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p}>
                <td>{p}</td>
                <td>
                  {byPerson[p].map(({ dept, o }, i) => (
                    <span key={i}>
                      {i > 0 && ' · '}
                      <Link href={`/production/${o.id}`}>{o.jo_number}</Link> ({dept}, due {dateFmt(o.deadline)})
                    </span>
                  ))}
                </td>
              </tr>
            ))}
            {!people.length && <tr><td colSpan={2} className="muted">No staff assigned yet. Assign staff when creating a Job Order.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
