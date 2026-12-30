import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { STAGES, dateFmt, displayStaffAssignment, isDelayed } from '@/lib/format';
import Board, { type Card, type StockShortage } from './Board';

export default async function Production() {
  const profile = await getProfile();

  const supabase = await createClient();
  const [ordersResult, shortagesResult] = await Promise.all([
    supabase.from('job_orders')
      .select('id, jo_number, deadline, status, stage, payment_status, assigned_staff, organization_name, customers(name, organization), job_order_items(quantity)')
      .neq('status', 'Cancelled')
      .order('deadline', { ascending: true, nullsFirst: false }),
    supabase.rpc('production_material_shortages'),
  ]);
  if (ordersResult.error) throw new Error(`Could not load production jobs: ${ordersResult.error.message}`);
  const orders = ordersResult.data;

  const cards: Card[] = (orders || []).map((o: any) => ({
    id: o.id,
    jo_number: o.jo_number,
    organization: o.organization_name || o.customers?.organization || o.customers?.name || '',
    qty: (o.job_order_items || []).reduce((t: number, i: any) => t + i.quantity, 0),
    deadline: dateFmt(o.deadline),
    stage: o.stage,
    status: o.status,
    payment: o.payment_status,
    delayed: isDelayed(o.deadline, o.status, o.stage),
    staff: Object.values((o.assigned_staff || {}) as Record<string, string>).map(displayStaffAssignment).join(', '),
  }));

  const delayed = cards.filter((c) => c.delayed);
  const stockShortages = (shortagesResult.data || []) as StockShortage[];
  return (
    <>
      <div className="row">
        <h1 className="grow">Production Board</h1>
        <Link className="btn secondary" href="/production/schedule">Schedule</Link>
      </div>
      <p className="muted">
        Flow: cashier confirms Pending after downpayment, an admin approves Design, then a manager approves it before production. Production advances the job through Printing Preparation, Printing, Heat Press, Cutting, Sewing, Quality Control, Packing, and Completed. An admin or manager records Delivery / Release. Drag an approved job to the next stage, or use its approval button. Jobs may proceed when recipe stock is short; the shortage notice remains until stock is replenished.
      </p>
      <Board
        columns={STAGES}
        cards={cards}
        role={profile.role}
        stockShortages={stockShortages}
        stockWarningError={shortagesResult.error?.message}
      />

      <div className="card">
        <h2>Delayed jobs ({delayed.length})</h2>
        <table>
          <thead><tr><th>Job Order</th><th>Team/Organization</th><th>Stage</th><th>Deadline</th></tr></thead>
          <tbody>
            {delayed.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/production/${c.id}`}>{c.jo_number}</Link></td>
                <td>{c.organization}</td><td>{c.stage}</td><td>{c.deadline}</td>
              </tr>
            ))}
            {!delayed.length && <tr><td colSpan={4} className="muted">No delayed jobs.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
