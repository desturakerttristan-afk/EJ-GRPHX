import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { STAGES, dateFmt, isDelayed, todayPH } from '@/lib/format';

const DONE = ['Ready for Pickup', 'Partially Delivered', 'Completed'];

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; stage?: string; staff?: string }>;
}) {
  const { m, stage = '', staff = '' } = await searchParams;
  const profile = await getProfile();
  const supabase = await createClient();

  const today = todayPH();
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? (m as string) : today.slice(0, 7);
  const [y, mo] = ym.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const startDow = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const prev = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  const monthLabel = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  let query = supabase
    .from('job_orders')
    .select('id, jo_number, deadline, status, stage, assigned_staff, customers(name)')
    .gte('deadline', `${ym}-01`)
    .lte('deadline', `${ym}-${String(daysInMonth).padStart(2, '0')}`)
    .neq('status', 'Cancelled')
    .eq('branch_id', profile.branch_id)
    .order('deadline');
  if (stage && STAGES.includes(stage)) query = query.eq('stage', stage);

  const { data } = await query;

  const term = staff.trim().toLowerCase();
  const jobs = ((data || []) as any[]).filter((o) =>
    !term || Object.values((o.assigned_staff || {}) as Record<string, string>).some((n) => String(n).toLowerCase().includes(term))
  );

  const byDay: Record<number, any[]> = {};
  jobs.forEach((o) => {
    const d = Number(String(o.deadline).slice(8, 10));
    (byDay[d] ||= []).push(o);
  });

  const tone = (o: any) => (DONE.includes(o.status) ? 'done' : isDelayed(o.deadline, o.status, o.stage) ? 'late' : 'open');
  const filterQs = `&stage=${encodeURIComponent(stage)}&staff=${encodeURIComponent(staff)}`;

  const cells: (number | null)[] = [...Array(startDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  return (
    <>
      <h1>Calendar of Orders</h1>
      <form className="row" method="get">
        <input type="hidden" name="m" value={ym} />
        <select name="stage" defaultValue={stage} style={{ width: 180 }}>
          <option value="">All stages</option>
          {STAGES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="grow"><input name="staff" defaultValue={staff} placeholder="Assigned employee name" /></div>
        <button className="btn secondary" type="submit">Filter</button>
      </form>

      <div className="row">
        <Link className="btn secondary" href={`/calendar?m=${prev}${filterQs}`}>← Prev</Link>
        <h2 className="grow" style={{ margin: 0, textAlign: 'center' }}>{monthLabel}</h2>
        <Link className="btn secondary" href={`/calendar?m=${next}${filterQs}`}>Next →</Link>
      </div>

      <div className="cal">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div className="cal-head" key={d}>{d}</div>)}
        {cells.map((d, i) => (
          <div className={`cal-cell${d && `${ym}-${String(d).padStart(2, '0')}` === today ? ' today' : ''}`} key={i}>
            {d && <div className="cal-day">{d}</div>}
            {d && (byDay[d] || []).map((o) => (
              <Link key={o.id} href={`/job-orders/${o.id}`} className={`cal-job ${tone(o)}`} title={`${o.jo_number} · ${o.customers?.name} · ${o.stage} · ${o.status}`}>
                {o.jo_number.replace(/^JO-\d{4}-/, '#')} {o.customers?.name}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <p className="muted"><span className="cal-job open" style={{ display: 'inline' }}>In progress</span>{' '}
        <span className="cal-job late" style={{ display: 'inline' }}>Delayed</span>{' '}
        <span className="cal-job done" style={{ display: 'inline' }}>Ready or delivered</span></p>

      <div className="card">
        <h2>Deadlines this month ({jobs.length})</h2>
        <table>
          <thead><tr><th>Deadline</th><th>Job Order</th><th>Customer</th><th>Stage</th><th>Status</th></tr></thead>
          <tbody>
            {jobs.map((o) => (
              <tr key={o.id}>
                <td>{dateFmt(o.deadline)}</td>
                <td><Link href={`/job-orders/${o.id}`}>{o.jo_number}</Link></td>
                <td>{o.customers?.name}</td><td>{o.stage}</td><td>{o.status}</td>
              </tr>
            ))}
            {!jobs.length && <tr><td colSpan={5} className="muted">No deadlines match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
