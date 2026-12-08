import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { STAGES, dateFmt, displayStaffAssignment, isDelayed } from '@/lib/format';
import Board, { type Card } from './Board';

export default async function Production() {
  const profile = await getProfile();

  const supabase = await createClient();
  const { data: orders } = await supabase
    .from('job_orders')
    .select('id, jo_number, deadline, status, stage, payment_status, assigned_staff, customers(name), job_order_items(quantity)')
    .neq('status', 'Cancelled')
    .order('deadline', { ascending: true, nullsFirst: false });

  const cards: Card[] = (orders || []).map((o: any) => ({
    id: o.id,
    jo_number: o.jo_number,
    customer: o.customers?.name || '',
    qty: (o.job_order_items || []).reduce((t: number, i: any) => t + i.quantity, 0),
    deadline: dateFmt(o.deadline),
    stage: o.stage,
    status: o.status,
    payment: o.payment_status,
    delayed: isDelayed(o.deadline, o.status, o.stage),
    staff: Object.values((o.assigned_staff || {}) as Record<string, string>).map(displayStaffAssignment).join(', '),
  }));

  const delayed = cards.filter((c) => c.delayed);
  return (
    <>
      <div className="row">
        <h1 className="grow">Production Board</h1>
        <Link className="btn secondary" href="/production/schedule">Schedule</Link>
      </div>
      <p className="muted">
        Flow: cashier confirms Pending after downpayment, designer approves Design, then a manager must approve the design before production. Production advances the job through Printing Preparation, Printing, Heat Press, Cutting, Sewing, Quality Control, Packing, and Completed. An admin or manager records Delivery / Release. Each approval advances one stage only.
      </p>
      <Board columns={STAGES} cards={cards} role={profile.role} />

      <div className="card">
        <h2>Delayed jobs ({delayed.length})</h2>
        <table>
          <thead><tr><th>Job Order</th><th>Customer</th><th>Stage</th><th>Deadline</th></tr></thead>
          <tbody>
            {delayed.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/production/${c.id}`}>{c.jo_number}</Link></td>
                <td>{c.customer}</td><td>{c.stage}</td><td>{c.deadline}</td>
              </tr>
            ))}
            {!delayed.length && <tr><td colSpan={4} className="muted">No delayed jobs.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
