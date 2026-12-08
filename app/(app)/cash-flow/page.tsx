import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso, dateFmt, dateTimeFmt, METHODS, CASH_IN_SOURCES, SELL_ROLES, todayPH, addDays, isYmd } from '@/lib/format';
import { addCashIn } from './actions';
import PrintReport from './PrintReport';
import SubmitButton from '@/app/SubmitButton';

const sum = (rows: any[] | null, key = 'amount') => (rows || []).reduce((t, r) => t + Number(r[key] || 0), 0);

export default async function CashFlow({ searchParams }: { searchParams: Promise<{ d?: string; error?: string; ok?: string }> }) {
  const sp = await searchParams;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect('/');

  const today = todayPH();
  const d = isYmd(sp.d) && sp.d <= today ? sp.d : today;
  const branchId = profile.branch_id;
  const start = `${d}T00:00:00+08:00`;
  const end = `${addDays(d, 1)}T00:00:00+08:00`;

  const supabase = await createClient();
  const withBranch = (q: any) => (branchId ? q.eq('branch_id', branchId) : q);

  const [opening, pays, other, spent, pending, trend] = await Promise.all([
    supabase.rpc('cash_opening', { d, b: branchId }),
    withBranch(supabase.from('payments').select('amount, method, receipt_no, paid_at, job_orders(jo_number, customers(name))').gte('paid_at', start).lt('paid_at', end).order('paid_at')),
    withBranch(supabase.from('other_cash_in').select('amount, method, source, description, created_at').eq('received_on', d).order('created_at')),
    withBranch(supabase.from('expenses').select('expense_no, amount, method, category, description').eq('status', 'Approved').eq('expense_date', d).order('created_at')),
    withBranch(supabase.from('expenses').select('amount').eq('status', 'Pending Approval').eq('expense_date', d)),
    supabase.rpc('cash_flow_range', { d_from: addDays(d, -13), d_to: d, b: branchId }),
  ]);

  const err = sp.error || opening.error?.message || trend.error?.message;
  const open = Number(opening.data || 0);
  const collections = sum(pays.data);
  const otherIn = sum(other.data);
  const out = sum(spent.data);
  const closing = open + collections + otherIn - out;
  const pendingTotal = sum(pending.data);

  const byMethod = METHODS.map((m) => {
    const inn = sum((pays.data || []).filter((r: any) => r.method === m)) + sum((other.data || []).filter((r: any) => r.method === m));
    const o = sum((spent.data || []).filter((r: any) => r.method === m));
    return { m, inn, o, net: inn - o };
  }).filter((r) => r.inn || r.o);

  const branchName = profile.branches?.[0]?.name || 'Your branch';
  const q = (nd: string) => `/cash-flow?d=${nd}`;

  return (
    <section className="cash-flow-page" aria-labelledby="cash-flow-title">
      <header className="cash-flow-heading">
        <h1 id="cash-flow-title">Cash Flow</h1>
        <p>Daily money in, expenses, and closing balance.</p>
      </header>
      {err && <div className="error">{err}</div>}
      {sp.ok && <div className="note noprint">{sp.ok}</div>}

      <form className="card row noprint cash-flow-filters" method="get">
        <div><label>Date</label><input type="date" name="d" defaultValue={d} max={today} /></div>
        <div className="cash-flow-filter-actions">
          <button className="btn" type="submit">Show report</button>
          <Link className="btn secondary" href={q(addDays(d, -1))}>← Previous day</Link>
          {d < today && <Link className="btn secondary" href={q(addDays(d, 1))}>Next day →</Link>}
          <PrintReport />
        </div>
      </form>

      <p className="muted cash-flow-context">Showing: {branchName || 'Branch not found'} · {dateFmt(d)}</p>

      <div className="cash-flow-equation" aria-label="Opening balance plus money received minus approved expenses equals closing balance">
        <span>Opening balance</span><b aria-hidden="true">+</b>
        <span>Money received</span><b aria-hidden="true">-</b>
        <span>Approved expenses</span><b aria-hidden="true">=</b>
        <span>Closing balance</span>
      </div>
      <p className="muted cash-flow-balance-note">
        Opening balance includes money recorded before this date.
      </p>

      <div className="grid cash-flow-kpis">
        <div className="card kpi cash-flow-kpi">
          <div className="label">Opening balance</div>
          <div className="value">{peso(open)}</div>
        </div>
        <div className="card kpi cash-flow-kpi">
          <div className="label">Money received</div>
          <div className="value pos">{peso(collections + otherIn)}</div>
        </div>
        <div className="card kpi cash-flow-kpi">
          <div className="label">Approved expenses</div>
          <div className="value neg">{peso(out)}</div>
        </div>
        <div className="card kpi cash-flow-kpi cash-flow-closing">
          <div className="label">Closing balance</div>
          <div className="value">{peso(closing)}</div>
        </div>
      </div>
      {pendingTotal > 0 && (
        <div className="note">{peso(pendingTotal)} in expenses for this date are waiting for approval. They are not included in the closing balance.</div>
      )}

      <div className="two">
        <div className="card">
          <h2>Money received from Job Orders</h2>
          <table>
            <thead><tr><th>Receipt</th><th>Job Order</th><th>Method</th><th className="num">Received</th></tr></thead>
            <tbody>
              {(pays.data || []).map((p: any) => (
                <tr key={p.receipt_no}>
                  <td>{p.receipt_no}<div className="muted" style={{ fontSize: 12 }}>{dateTimeFmt(p.paid_at)}</div></td>
                  <td>{p.job_orders?.jo_number}<div className="muted" style={{ fontSize: 12 }}>{p.job_orders?.customers?.name}</div></td>
                  <td>{p.method}</td>
                  <td className="num">{peso(p.amount)}</td>
                </tr>
              ))}
              {!pays.data?.length && <tr><td colSpan={4} className="muted">No Job Order payments this day.</td></tr>}
              <tr className="total-row"><td colSpan={3}>Total Job Order payments</td><td className="num">{peso(collections)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Other money received</h2>
          <table>
            <thead><tr><th>Source</th><th>Method</th><th className="num">Received</th></tr></thead>
            <tbody>
              {(other.data || []).map((o: any, i: number) => (
                <tr key={i}><td>{o.source}<div className="muted" style={{ fontSize: 12 }}>{o.description || ''}</div></td><td>{o.method}</td><td className="num">{peso(o.amount)}</td></tr>
              ))}
              {!other.data?.length && <tr><td colSpan={3} className="muted">No other money received this day.</td></tr>}
              <tr className="total-row"><td colSpan={2}>Total other money received</td><td className="num">{peso(otherIn)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Approved expenses</h2>
        <table>
          <thead><tr><th>No.</th><th>Category</th><th>Details</th><th>Method</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {(spent.data || []).map((e: any) => (
              <tr key={e.expense_no}><td>{e.expense_no}</td><td>{e.category}</td><td>{e.description}</td><td>{e.method}</td><td className="num">{peso(e.amount)}</td></tr>
            ))}
            {!spent.data?.length && <tr><td colSpan={5} className="muted">No approved expenses this day.</td></tr>}
            <tr className="total-row"><td colSpan={4}>Total approved expenses</td><td className="num">{peso(out)}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Money movement by payment method</h2>
        <table>
          <thead><tr><th>Method</th><th className="num">Money in</th><th className="num">Money out</th><th className="num">Net change</th></tr></thead>
          <tbody>
            {byMethod.map((r) => (
              <tr key={r.m}><td>{r.m}</td><td className="num">{peso(r.inn)}</td><td className="num">{peso(r.o)}</td><td className={`num ${r.net < 0 ? 'neg' : ''}`}>{peso(r.net)}</td></tr>
            ))}
            {!byMethod.length && <tr><td colSpan={4} className="muted">No movement this day.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card noprint">
        <h2>Add other money received</h2>
        <p className="muted">Only add income not linked to a Job Order. Job Order payments appear automatically.</p>
        <form action={addCashIn}>
          <div className="form-grid">
            <div><label>Date received</label><input name="received_on" type="date" defaultValue={d} max={today} /></div>
            <div><label>Source of money</label><select name="source">{CASH_IN_SOURCES.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div><label>Amount received (PHP)</label><input name="amount" type="number" min="0.01" step="0.01" required /></div>
            <div><label>Payment method</label><select name="method">{METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div className="span-all"><label>Description (required for “Other”)</label><input name="description" /></div>
            <div className="span-all"><label>Reference number (optional)</label><input name="reference" /></div>
          </div>
          <p><SubmitButton pendingText="Saving…">Save money received</SubmitButton></p>
        </form>
      </div>

      <div className="card">
        <h2>Daily summary · last 14 days</h2>
        <table>
          <thead><tr><th>Date</th><th className="num">Job Order payments</th><th className="num">Other received</th><th className="num">Approved expenses</th><th className="num">Net change</th></tr></thead>
          <tbody>
            {[...(trend.data || [])].reverse().map((r: any) => {
              const net = Number(r.collections) + Number(r.other_in) - Number(r.spent);
              return (
                <tr key={r.day}>
                  <td><Link href={q(r.day)}>{dateFmt(r.day)}</Link></td>
                  <td className="num">{peso(r.collections)}</td><td className="num">{peso(r.other_in)}</td><td className="num">{peso(r.spent)}</td>
                  <td className={`num ${net < 0 ? 'neg' : ''}`}>{peso(net)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
