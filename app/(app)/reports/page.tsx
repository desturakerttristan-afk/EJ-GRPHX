import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { peso, dateFmt, METHODS, WORK_STAGES, todayPH, isYmd, stockQty, wholeQty } from '@/lib/format';
import { fetchAll, sumBy } from '@/lib/data';
import { comparableProductionCost } from '@/lib/production-costing';
import PrintReport from '../cash-flow/PrintReport';
import { HBars } from '../Charts';

export default async function Reports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; error?: string }> }) {
  const sp = await searchParams;
  const profile = await getProfile();
  if (!MANAGER_ROLES.includes(profile.role)) redirect('/');

  const today = todayPH();
  const to = isYmd(sp.to) && sp.to <= today ? sp.to : today;
  let from = isYmd(sp.from) ? sp.from : `${today.slice(0, 7)}-01`;
  if (from > to) from = to;
  const b = profile.branch_id;
  const startTs = `${from}T00:00:00+08:00`;
  const endTs = `${new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)}T00:00:00+08:00`;

  const supabase = await createClient();
  const br = (q: any, col = 'branch_id') => (b ? q.eq(col, b) : q);

  const [pays, orders, exps, cashIn, costs, logs, productLines, moves, items] = await Promise.all([
    fetchAll((x, y) => br(supabase.from('payments').select('amount, method').gte('paid_at', startTs).lt('paid_at', endTs).order('paid_at')).range(x, y)),
    fetchAll((x, y) => br(supabase.from('job_orders').select('total_amount, balance, status, customers(name)').gte('order_date', from).lte('order_date', to).neq('status', 'Cancelled').order('order_date')).range(x, y)),
    fetchAll((x, y) => br(supabase.from('expenses').select('amount, category').eq('status', 'Approved').gte('expense_date', from).lte('expense_date', to).order('expense_date')).range(x, y)),
    fetchAll((x, y) => br(supabase.from('other_cash_in').select('amount').gte('received_on', from).lte('received_on', to).order('received_on')).range(x, y)),
    fetchAll((x, y) => br(supabase.from('production_costs').select('total_cost, materials_cost, materials_cost_status, job_orders!inner(total_amount, order_date, branch_id, status)').gte('job_orders.order_date', from).lte('job_orders.order_date', to).neq('job_orders.status', 'Cancelled').order('job_order_id'), 'job_orders.branch_id').range(x, y)),
    fetchAll((x, y) => br(supabase.from('production_logs').select('stage, completed_qty, rejected_qty, minutes, worked_by, profiles(full_name), job_orders!inner(branch_id)').gte('created_at', startTs).lt('created_at', endTs).order('created_at'), 'job_orders.branch_id').range(x, y)),
    fetchAll((x, y) => br(supabase.from('job_order_items').select('product_category, quantity, line_total, job_orders!inner(order_date, status, branch_id)').gte('job_orders.order_date', from).lte('job_orders.order_date', to).neq('job_orders.status', 'Cancelled').order('job_order_id'), 'job_orders.branch_id').range(x, y)),
    fetchAll((x, y) => br(supabase.from('inventory_moves').select('id, kind, qty_change, reason, created_at, inventory_items(name, unit), job_orders(jo_number)').gte('created_at', startTs).lt('created_at', endTs).order('created_at', { ascending: false })).range(x, y)),
    fetchAll((x, y) => br(supabase.from('inventory_items').select('name, unit, stock_qty, reorder_level').eq('active', true).order('name')).range(x, y)),
  ]);

  const collections = sumBy(pays);
  const otherIn = sumBy(cashIn);
  const spent = sumBy(exps);
  const sales = sumBy(orders, 'total_amount');
  const receivable = sumBy(orders, 'balance');

  const catRows = [...new Set(exps.map((e: any) => e.category))]
    .map((c) => ({ label: c as string, value: sumBy(exps.filter((e: any) => e.category === c)) }))
    .sort((p, q) => q.value - p.value);

  const custTotals = new Map<string, number>();
  orders.forEach((o: any) => custTotals.set(o.customers?.name || '—', (custTotals.get(o.customers?.name || '—') || 0) + Number(o.total_amount)));
  const topCustomers = [...custTotals.entries()].sort((p, q) => q[1] - p[1]).slice(0, 8);

  const reportableCosts = costs
    .map((cost: any) => ({ ...cost, comparable_cost: comparableProductionCost(cost) }))
    .filter((cost: any) => cost.comparable_cost !== null);
  const costed = reportableCosts.length;
  const costedSales = sumBy(reportableCosts.map((c: any) => ({ v: c.job_orders?.total_amount })), 'v');
  const costTotal = sumBy(reportableCosts, 'comparable_cost');

  const stageRows = WORK_STAGES.map((s) => {
    const r = logs.filter((l: any) => l.stage === s);
    const done = sumBy(r, 'completed_qty'), rej = sumBy(r, 'rejected_qty');
    return { s, done, rej, min: sumBy(r, 'minutes'), rate: done + rej ? (rej / (done + rej)) * 100 : 0 };
  }).filter((r) => r.done || r.rej || r.min);

  const productTotals = new Map<string, { quantity: number; sales: number }>();
  productLines.forEach((line: any) => {
    const category = line.product_category || 'Uncategorized';
    const total = productTotals.get(category) || { quantity: 0, sales: 0 };
    total.quantity += Number(line.quantity || 0);
    total.sales += Number(line.line_total || 0);
    productTotals.set(category, total);
  });
  const topProducts = [...productTotals.entries()]
    .map(([category, total]) => ({ category, ...total }))
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 10);

  const employeeTotals = new Map<string, { name: string; completed: number; rejected: number; minutes: number; entries: number }>();
  logs.forEach((log: any) => {
    const id = log.worked_by || 'unassigned';
    const total = employeeTotals.get(id) || {
      name: log.profiles?.full_name || 'Unassigned',
      completed: 0,
      rejected: 0,
      minutes: 0,
      entries: 0,
    };
    total.completed += Number(log.completed_qty || 0);
    total.rejected += Number(log.rejected_qty || 0);
    total.minutes += Number(log.minutes || 0);
    total.entries += 1;
    employeeTotals.set(id, total);
  });
  const employeeRows = [...employeeTotals.entries()]
    .map(([id, total]) => ({ id, ...total }))
    .sort((a, b) => b.completed - a.completed);

  const movementTotals = moves.reduce((total: { incoming: number; outgoing: number; adjustments: number }, move: any) => {
    const qty = Number(move.qty_change || 0);
    if (move.kind === 'Stock In') total.incoming += qty;
    else if (move.kind === 'Stock Out') total.outgoing += Math.abs(qty);
    else total.adjustments += qty;
    return total;
  }, { incoming: 0, outgoing: 0, adjustments: 0 });
  const consumptionTotals = new Map<string, { unit: string; quantity: number }>();
  moves.filter((move: any) => move.kind === 'Stock Out').forEach((move: any) => {
    const name = move.inventory_items?.name || 'Unknown item';
    const total = consumptionTotals.get(name) || { unit: move.inventory_items?.unit || '', quantity: 0 };
    total.quantity += Math.abs(Number(move.qty_change || 0));
    consumptionTotals.set(name, total);
  });
  const topConsumption = [...consumptionTotals.entries()]
    .map(([name, total]) => ({ name, ...total }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 10);

  const low = items.filter((i: any) => Number(i.reorder_level) > 0 && Number(i.stock_qty) <= Number(i.reorder_level));
  const qs = `from=${from}&to=${to}${b ? `&b=${b}` : ''}`;
  const branchName = profile.branches?.[0]?.name || 'Your branch';

  return (
    <>
      <h1>Reports</h1>
      {sp.error && <div className="error">{sp.error}</div>}
      <form className="row noprint" method="get">
        <div><label>From</label><input type="date" name="from" defaultValue={from} max={today} /></div>
        <div><label>To</label><input type="date" name="to" defaultValue={to} max={today} /></div>
        <div style={{ alignSelf: 'flex-end' }} className="row"><button className="btn" type="submit">Show</button><PrintReport /></div>
      </form>
      <p className="muted">{branchName} · {dateFmt(from)} to {dateFmt(to)} · Print report to save as PDF.</p>

      <div className="grid">
        <div className="card kpi"><div className="label">Sales (job orders dated in range)</div><div className="value">{peso(sales)}</div><div className="muted">{orders.length} orders</div></div>
        <div className="card kpi"><div className="label">Collections</div><div className="value">{peso(collections)}</div></div>
        <div className="card kpi"><div className="label">Approved expenses</div><div className="value">{peso(spent)}</div></div>
        <div className="card kpi"><div className="label">Net cash movement</div><div className={`value ${collections + otherIn - spent < 0 ? 'neg' : 'pos'}`}>{peso(collections + otherIn - spent)}</div><div className="muted">incl. other cash-in {peso(otherIn)}</div></div>
        <div className="card kpi"><div className="label">Unpaid balance on these orders</div><div className="value">{peso(receivable)}</div></div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Collections by method</h2>
          <table><tbody>
            {METHODS.map((m) => ({ m, v: sumBy(pays.filter((p: any) => p.method === m)) })).filter((r) => r.v).map((r) => <tr key={r.m}><td>{r.m}</td><td className="num">{peso(r.v)}</td></tr>)}
            {!pays.length && <tr><td className="muted">No payments in this range.</td></tr>}
            <tr className="total-row"><td>Total</td><td className="num">{peso(collections)}</td></tr>
          </tbody></table>
        </div>
        <div className="card">
          <h2>Expenses by category</h2>
          {catRows.length ? <HBars rows={catRows.map((r) => ({ label: r.label, value: r.value, note: peso(r.value) }))} /> : <p className="muted">No approved expenses in this range.</p>}
        </div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Top customers by sales</h2>
          <table><tbody>
            {topCustomers.map(([n, v]) => <tr key={n}><td>{n}</td><td className="num">{peso(v)}</td></tr>)}
            {!topCustomers.length && <tr><td className="muted">No orders in this range.</td></tr>}
          </tbody></table>
        </div>
        <div className="card">
          <h2>Estimated job profit</h2>
          <table><tbody>
            <tr><td>Orders with costing saved</td><td className="num">{costed} of {orders.length}</td></tr>
            <tr><td>Their order total</td><td className="num">{peso(costedSales)}</td></tr>
            <tr><td>Their production cost</td><td className="num">{peso(costTotal)}</td></tr>
            <tr className="total-row"><td>Estimated profit</td><td className="num">{peso(costedSales - costTotal)}</td></tr>
          </tbody></table>
          <p className="muted">
            Costed orders only; excludes general expenses.
            {costs.length > reportableCosts.length && ` ${costs.length - reportableCosts.length} orders with incomplete recipes are excluded.`}
          </p>
        </div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Production output and rejects</h2>
          <table>
            <thead><tr><th>Stage</th><th className="num">Done</th><th className="num">Rejected</th><th className="num">Reject %</th><th className="num">Minutes</th></tr></thead>
            <tbody>
              {stageRows.map((r) => <tr key={r.s}><td>{r.s}</td><td className="num">{r.done}</td><td className="num">{r.rej}</td><td className="num">{r.rate.toFixed(1)}%</td><td className="num">{r.min}</td></tr>)}
              {!stageRows.length && <tr><td colSpan={5} className="muted">No work entries in this range.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Production activity by employee</h2>
          <p className="muted">The same units may be counted at multiple stages.</p>
          <table>
            <thead><tr><th>Employee</th><th className="num">Completed</th><th className="num">Rejected</th><th className="num">Minutes</th><th className="num">Entries</th></tr></thead>
            <tbody>
              {employeeRows.map((r) => <tr key={r.id}><td>{r.name}</td><td className="num">{r.completed}</td><td className="num">{r.rejected}</td><td className="num">{r.minutes}</td><td className="num">{r.entries}</td></tr>)}
              {!employeeRows.length && <tr><td colSpan={5} className="muted">No employee work entries in this range.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Top-selling product categories</h2>
          <p className="muted">Sales before order discounts.</p>
          <table>
            <thead><tr><th>Category</th><th className="num">Quantity</th><th className="num">Sales</th></tr></thead>
            <tbody>
              {topProducts.map((r) => <tr key={r.category}><td>{r.category}</td><td className="num">{r.quantity}</td><td className="num">{peso(r.sales)}</td></tr>)}
              {!topProducts.length && <tr><td colSpan={3} className="muted">No job-order items in this range.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Inventory movements in range</h2>
          <div className="grid">
            <div><div className="label">Stock in</div><strong>{stockQty(movementTotals.incoming)}</strong></div>
            <div><div className="label">Stock out</div><strong>{stockQty(movementTotals.outgoing)}</strong></div>
            <div><div className="label">Net adjustments</div><strong>{stockQty(movementTotals.adjustments)}</strong></div>
          </div>
          <h3>Most-used items</h3>
          <table><tbody>
            {topConsumption.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{stockQty(r.quantity)} {r.unit}</td></tr>)}
            {!topConsumption.length && <tr><td className="muted">No stock-out movements in this range.</td></tr>}
          </tbody></table>
        </div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Low stock now</h2>
          <table><tbody>
            {low.map((i: any) => <tr key={i.name}><td>{i.name}</td><td className="num">{stockQty(i.stock_qty)} {i.unit} (reorder at {wholeQty(i.reorder_level)})</td></tr>)}
            {!low.length && <tr><td className="muted">Nothing is below its reorder level.</td></tr>}
          </tbody></table>
        </div>
        <div className="card">
          <h2>Recent inventory movements</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Item</th><th>Type</th><th className="num">Change</th><th>Job Order / Reason</th></tr></thead>
              <tbody>
                {moves.slice(0, 50).map((move: any) => (
                  <tr key={move.id}>
                    <td>{dateFmt(move.created_at.slice(0, 10))}</td>
                    <td>{move.inventory_items?.name || 'Unknown item'}</td>
                    <td>{move.kind}</td>
                    <td className={`num ${Number(move.qty_change) < 0 ? 'neg' : 'pos'}`}>{Number(move.qty_change) > 0 ? '+' : ''}{stockQty(move.qty_change)} {move.inventory_items?.unit || ''}</td>
                    <td>{move.job_orders?.jo_number || move.reason || '—'}</td>
                  </tr>
                ))}
                {!moves.length && <tr><td colSpan={5} className="muted">No stock movements in this range.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card noprint">
        <h2>Export to Excel (CSV)</h2>
        <p className="muted">Exports use the selected dates and branch.</p>
        <div className="row">
          {[['orders', 'Job orders'], ['payments', 'Payments'], ['expenses', 'Expenses'], ['inventory', 'Inventory (current)'], ['product-sales', 'Product sales'], ['production', 'Production output'], ['inventory-movements', 'Inventory movements']].map(([t, label]) => (
            <Link key={t} className="btn secondary" href={`/reports/export?type=${t}&${qs}`} prefetch={false}>{label}</Link>
          ))}
        </div>
      </div>
    </>
  );
}
