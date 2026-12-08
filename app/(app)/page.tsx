import Link from 'next/link';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { addDays, dateFmt, peso, STOCK_ROLES, todayPH, STATUSES } from '@/lib/format';
import { fetchAll, sumBy, lastMonths, monthLabel } from '@/lib/data';
import { comparableProductionCost } from '@/lib/production-costing';
import { dashboardRangeCookieName, isCalendarDate } from '@/lib/dashboard-preferences';
import { DonutChart, HBars, Sparkline, TrendChart } from './Charts';
import DashboardPeriodSwitcher from './DashboardPeriodSwitcher';
import { saveDashboardRange } from './dashboard-actions';

function DashboardDataError({ errors }: { errors: string[] }) {
  return (
    <>
      <h1>Dashboard</h1>
      <div className="error">
        <strong>Dashboard data could not be loaded.</strong>
        <p>Check that the Supabase migrations are installed and that your account can access these records:</p>
        <ul>{errors.map((error) => <li key={error}><code>{error}</code></li>)}</ul>
      </div>
    </>
  );
}

function labelQueryError<T>(label: string, query: Promise<T>): Promise<T> {
  return query.catch((error: unknown) => {
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  });
}

const DASHBOARD_PERIODS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['quarter', 'This quarter'],
  ['year', 'This year'],
  ['custom', 'Custom range'],
] as const;
type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number][0];

const ROLE_WELCOME_LABELS: Record<string, string> = {
  owner: 'Admin',
  manager: 'Manager',
  cashier: 'Cashier',
  designer: 'Designer',
  production: 'Production',
  inventory: 'Inventory',
};

function dashboardPeriodRange(period: DashboardPeriod, today: string): [string, string] {
  const month = Number(today.slice(5, 7));
  switch (period) {
    case 'today':
      return [today, today];
    case 'yesterday': {
      const yesterday = addDays(today, -1);
      return [yesterday, yesterday];
    }
    case 'week': {
      const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
      return [addDays(today, -((weekday + 6) % 7)), today];
    }
    case 'month':
      return [`${today.slice(0, 7)}-01`, today];
    case 'quarter': {
      const firstMonth = Math.floor((month - 1) / 3) * 3 + 1;
      return [`${today.slice(0, 4)}-${String(firstMonth).padStart(2, '0')}-01`, today];
    }
    case 'year':
      return [`${today.slice(0, 4)}-01-01`, today];
    default:
      return [today, today];
  }
}

function dashboardBuckets(from: string, to: string) {
  const dayCount = Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  const unit = dayCount <= 31 ? 'day' : dayCount <= 730 ? 'month' : 'year';
  const keys: string[] = [];

  if (unit === 'day') {
    for (let day = from; day <= to; day = addDays(day, 1)) keys.push(day);
  } else if (unit === 'month') {
    let month = from.slice(0, 7);
    const lastMonth = to.slice(0, 7);
    while (month <= lastMonth) {
      keys.push(month);
      const [year, value] = month.split('-').map(Number);
      month = value === 12 ? `${year + 1}-01` : `${year}-${String(value + 1).padStart(2, '0')}`;
    }
  } else {
    for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) keys.push(String(year));
  }

  return {
    keys,
    keyFor: (date: string) => unit === 'day' ? date.slice(0, 10) : unit === 'month' ? date.slice(0, 7) : date.slice(0, 4),
    label: (key: string) => unit === 'day' ? key.slice(5) : unit === 'month' ? monthLabel(key) : key,
    unit,
  };
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; period?: string; error?: string }> }) {
  const search = await searchParams;
  const profile = await getProfile();
  const welcomeRole = ROLE_WELCOME_LABELS[profile.role] || 'Staff';
  // Financial dashboard figures are owner-only. Other staff see operational counts only.
  const sells = profile.role === 'owner';
  const canManage = MANAGER_ROLES.includes(profile.role);
  const canViewInventoryValue = STOCK_ROLES.includes(profile.role);
  const supabase = await createClient();

  const ymd = todayPH();
  const endToday = `${addDays(ymd, 1)}T00:00:00+08:00`;
  const defaultFrom = `${lastMonths(ymd, 6)[0]}-01`;
  const savedRangeValue = (await cookies()).get(dashboardRangeCookieName(profile.id))?.value;
  const savedRangeParts = savedRangeValue?.split(',');
  const savedRange: [string, string] | null = (() => {
    const savedFrom = savedRangeParts?.[0];
    const savedTo = savedRangeParts?.[1];
    if (!isCalendarDate(savedFrom) || !isCalendarDate(savedTo) || savedFrom > savedTo || savedTo > ymd) return null;
    return [savedFrom, savedTo];
  })();
  const period = DASHBOARD_PERIODS.some(([key]) => key === search.period)
    ? search.period as DashboardPeriod
    : 'custom';
  const [periodFrom, periodTo] = period === 'custom'
    ? savedRange || [defaultFrom, ymd]
    : dashboardPeriodRange(period, ymd);
  const to = period === 'custom' && isCalendarDate(search.to) && search.to <= ymd ? search.to : periodTo;
  let from = period === 'custom' && isCalendarDate(search.from) && search.from <= ymd ? search.from : periodFrom;
  if (from > to) from = to;
  const startRange = `${from}T00:00:00+08:00`;
  const buckets = dashboardBuckets(from, to);

  const today7 = new Date(new Date(`${ymd}T00:00:00Z`).getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const lateExcludedStatuses = new Set(['Ready for Pickup', 'Partially Delivered', 'Completed', 'Cancelled']);
  const monthStart = `${ymd.slice(0, 7)}-01`;
  const salesRanges: [string, string][] = to < monthStart
    ? [[from, to], [monthStart, ymd]]
    : [[from < monthStart ? from : monthStart, ymd]];

  let dashboardData: any[];
  try {
    dashboardData = await Promise.all([
      sells
        ? labelQueryError('Payments', fetchAll((a, b) => supabase.from('payments')
          .select('amount, paid_at')
          .gte('paid_at', startRange)
          .lt('paid_at', endToday)
          .order('paid_at')
          .order('id')
          .range(a, b)))
        : Promise.resolve([] as any[]),
      labelQueryError('Job orders', fetchAll((a, b) => supabase.from('job_orders')
        .select('status, stage, deadline')
        .neq('status', 'Completed')
        .neq('status', 'Cancelled')
        .order('id')
        .range(a, b))),
      sells
        ? Promise.all(salesRanges.map(([rangeFrom, rangeTo]) =>
          labelQueryError('Job-order sales', fetchAll((a, b) => supabase.from('job_orders')
            .select('total_amount, order_date')
            .gte('order_date', rangeFrom)
            .lte('order_date', rangeTo)
            .neq('status', 'Cancelled')
            .order('order_date')
            .order('id')
            .range(a, b))))
        ).then((groups) => groups.flat())
        : Promise.resolve([] as any[]),
      sells
        ? labelQueryError('Outstanding receivables', fetchAll((a, b) => supabase.from('job_orders')
          .select('balance')
          .gt('balance', 0)
          .neq('status', 'Cancelled')
          .order('id')
          .range(a, b)))
        : Promise.resolve([] as any[]),
      supabase.from('job_orders')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'Completed'),
      sells
        ? labelQueryError('Expenses', fetchAll((a, b) => supabase.from('expenses')
          .select('amount, expense_date')
          .eq('status', 'Approved')
          .gte('expense_date', from)
          .lte('expense_date', to)
          .order('expense_date')
          .order('id')
          .range(a, b)))
        : Promise.resolve([] as any[]),
      sells
        ? supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('status', 'Pending Approval')
        : Promise.resolve({ count: 0, error: null } as any),
      labelQueryError('Inventory', fetchAll((a, b) => supabase.from('inventory_items')
        .select('stock_qty, reorder_level, unit_cost')
        .eq('active', true)
        .order('id')
        .range(a, b))),
      canManage
        ? labelQueryError('Production costing', fetchAll((a, b) => supabase.from('production_costs')
          .select('total_cost, materials_cost, materials_cost_status, job_orders!inner(total_amount, order_date, status)')
          .gte('job_orders.order_date', from)
          .lte('job_orders.order_date', to)
          .neq('job_orders.status', 'Cancelled')
          .order('job_order_id')
          .range(a, b)))
        : Promise.resolve([] as any[]),
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('Dashboard data query failed:', error);
    return <DashboardDataError errors={[detail]} />;
  }

  const [allPayments, jobOrders, salesOrders, openReceivables, completedOrderCount, expenses, awaiting, stock, costs] = dashboardData;
  const queryErrors = [
    ['Expenses awaiting approval', awaiting.error],
    ['Completed job orders', completedOrderCount.error],
  ].filter(([, error]) => error).map(([label, error]) => `${label}: ${error.message}`);
  if (queryErrors.length) {
    console.error('Dashboard data query failed:', queryErrors);
    return <DashboardDataError errors={queryErrors} />;
  }

  const inPH = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const pays = allPayments.filter((payment: any) => {
    const paidDate = inPH(payment.paid_at);
    return paidDate >= from && paidDate <= to;
  });
  const todayPays = allPayments.filter((payment: any) => inPH(payment.paid_at) === ymd);
  const activeOrders = jobOrders;
  const pendingOrders = jobOrders.filter((order: any) => order.status === 'Pending');
  const productionOrders = jobOrders.filter((order: any) =>
    order.stage !== null && !['Pending', 'Completed'].includes(order.stage));
  const upcomingOrders = jobOrders.filter((order: any) =>
    order.deadline >= ymd && order.deadline <= today7);
  const lateOrders = jobOrders.filter((order: any) =>
    order.deadline < ymd && !lateExcludedStatuses.has(order.status));
  const statusRows = jobOrders;
  const orders = sells ? salesOrders.filter((order: any) => order.order_date >= from && order.order_date <= to) : [];
  const todayOrders = sells ? salesOrders.filter((order: any) => order.order_date === ymd) : [];
  const monthOrders = sells ? salesOrders.filter((order: any) =>
    order.order_date >= monthStart && order.order_date <= ymd) : [];
  const collectedByBucket = buckets.keys.map((key) => sumBy(pays.filter((p: any) => buckets.keyFor(inPH(p.paid_at)) === key)));
  const spentByBucket = buckets.keys.map((key) => sumBy(expenses.filter((e: any) => buckets.keyFor(String(e.expense_date)) === key)));
  const salesByBucket = buckets.keys.map((key) => sumBy(orders.filter((o: any) => buckets.keyFor(String(o.order_date)) === key), 'total_amount'));
  const reportableCosts = costs
    .map((cost: any) => ({ ...cost, comparable_cost: comparableProductionCost(cost) }))
    .filter((cost: any) => cost.comparable_cost !== null);
  const costedProfitByKey = new Map<string, number>();
  reportableCosts.forEach((cost: any) => {
    const key = buckets.keyFor(String(cost.job_orders?.order_date || ''));
    costedProfitByKey.set(key, (costedProfitByKey.get(key) || 0) + Number(cost.job_orders?.total_amount || 0) - Number(cost.comparable_cost || 0));
  });
  const profitByBucket = buckets.keys.map((key) => costedProfitByKey.get(key) || 0);
  const todayTotal = sumBy(todayPays);
  const todaySalesTotal = sumBy(todayOrders, 'total_amount');
  const monthSalesTotal = sumBy(monthOrders, 'total_amount');
  const collectionsTotal = sumBy(pays);
  const expensesTotal = sumBy(expenses);
  const salesTotal = sumBy(orders, 'total_amount');
  const costedSales = sumBy(reportableCosts.map((cost: any) => ({ total: cost.job_orders?.total_amount })), 'total');
  const costTotal = sumBy(reportableCosts, 'comparable_cost');
  const estimatedProfit = costedSales - costTotal;
  const estimatedNetProfit = estimatedProfit - expensesTotal;
  const lowStock = stock.filter((i: any) => Number(i.stock_qty) > 0 && Number(i.reorder_level) > 0 && Number(i.stock_qty) <= Number(i.reorder_level)).length;
  const inventoryValue = stock.reduce((total: number, item: any) => total + Number(item.stock_qty || 0) * Number(item.unit_cost || 0), 0);
  const activeCount = String(activeOrders.length);
  const pendingCount = String(pendingOrders.length);
  const productionCount = String(productionOrders.length);
  const upcomingCount = String(upcomingOrders.length);
  const delayedCount = String(lateOrders.length);

  const featuredKpis: { label: string; value: string; icon: string; tone: string; note: string; trend?: number[] }[] = sells
    ? [
        { label: 'Collections in selected period', value: peso(collectionsTotal), icon: '₱', tone: 'violet', note: 'Payment date', trend: collectedByBucket },
        { label: 'Approved expenses in period', value: peso(expensesTotal), icon: '₱', tone: 'cyan', note: 'Expense date', trend: spentByBucket },
        { label: 'Total revenue', value: peso(salesTotal), icon: '↗', tone: 'blue', note: `${orders.length} orders · order date`, trend: salesByBucket },
        canManage
          ? { label: 'Estimated gross profit', value: peso(estimatedProfit), icon: '₱', tone: 'amber', note: `${reportableCosts.length} costed orders${costs.length > reportableCosts.length ? ` · ${costs.length - reportableCosts.length} incomplete` : ''}`, trend: profitByBucket }
          : { label: 'Outstanding receivables', value: peso(sumBy(openReceivables, 'balance')), icon: '↗', tone: 'amber', note: 'Current balance' },
      ]
    : [
        { label: 'Active job orders', value: activeCount, icon: '#', tone: 'blue', note: 'Open orders' },
        { label: 'Pending job orders', value: pendingCount, icon: '!', tone: 'violet', note: 'Awaiting action' },
        { label: 'Production in progress', value: productionCount, icon: '↗', tone: 'cyan', note: 'On the floor' },
        { label: 'Deadlines in next 7 days', value: upcomingCount, icon: '7', tone: 'amber', note: 'Upcoming' },
      ];

  const canViewJobOrders = profile.role !== 'inventory';
  const canViewProduction = ['owner', 'manager', 'designer', 'production', 'cashier'].includes(profile.role);
  const canViewInventory = profile.role !== 'production' && profile.role !== 'designer';
  const quickStats: { label: string; value: string; href?: string; tone: string }[] = [
    ...(sells
      ? [
          { label: 'Collections today', value: peso(todayTotal), href: '/cash-flow', tone: 'amber' },
          { label: 'Sales today', value: peso(todaySalesTotal), href: '/job-orders', tone: 'blue' },
          { label: 'Sales this month', value: peso(monthSalesTotal), href: '/job-orders', tone: 'cyan' },
          { label: 'Expenses awaiting approval', value: String(awaiting.count ?? 0), href: '/expenses', tone: 'violet' },
          { label: 'Outstanding receivables', value: peso(sumBy(openReceivables, 'balance')), href: '/job-orders', tone: 'blue' },
          ...(canManage ? [{ label: 'Estimated net profit*', value: peso(estimatedNetProfit), href: '/reports', tone: 'amber' }] : []),
        ]
      : []),
    ...(canViewInventoryValue ? [{ label: 'Total inventory value', value: peso(inventoryValue), href: '/inventory', tone: 'cyan' }] : []),
    { label: 'Completed orders', value: String(completedOrderCount.count ?? 0), href: canViewJobOrders ? '/job-orders?f=completed' : undefined, tone: 'cyan' },
    { label: 'Active job orders', value: activeCount, href: canViewJobOrders ? '/job-orders' : undefined, tone: 'blue' },
    { label: 'Pending job orders', value: pendingCount, href: canViewJobOrders ? '/job-orders' : undefined, tone: 'violet' },
    { label: 'Production in progress', value: productionCount, href: canViewProduction ? '/production' : undefined, tone: 'cyan' },
    { label: 'Deadlines in next 7 days', value: upcomingCount, href: canViewJobOrders ? '/job-orders' : undefined, tone: 'amber' },
    { label: 'Delayed job orders', value: delayedCount, href: canViewJobOrders ? '/job-orders' : undefined, tone: 'rose' },
    { label: 'Low-stock items', value: String(lowStock), href: canViewInventory ? '/inventory' : undefined, tone: 'rose' },
  ];

  const statusCounts = STATUSES.map((s) => ({ label: s, value: statusRows.filter((r: any) => r.status === s).length })).filter((r) => r.value > 0);

  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <h1 className="dashboard-welcome">
            Welcome, <span className="dashboard-welcome-accent">{welcomeRole}</span>
          </h1>
        </div>
        {sells && <span className="dashboard-range">{DASHBOARD_PERIODS.find(([key]) => key === period)?.[1]} · {dateFmt(from)} – {dateFmt(to)}</span>}
      </div>
      {search.error && <div className="error" role="alert">{search.error}</div>}

      {sells && (
        <>
          <DashboardPeriodSwitcher periods={DASHBOARD_PERIODS} activePeriod={period} from={from} to={to} />
          <form className="row noprint" action={saveDashboardRange} style={{ marginBottom: 18 }}>
            <div><label>From</label><input type="date" name="from" defaultValue={from} max={ymd} required /></div>
            <div><label>To</label><input type="date" name="to" defaultValue={to} max={ymd} required /></div>
            <button className="btn" type="submit" style={{ alignSelf: 'flex-end' }}>Apply custom dates</button>
          </form>
        </>
      )}

      <div className={`dashboard-overview${sells ? ' with-chart' : ''}`}>
        {sells && (
          <section className="card dashboard-chart-card">
            <div className="dashboard-section-heading">
              <div>
                <h2>Sales, collections and expenses</h2>
                <p className="muted">
                  {buckets.unit === 'day' ? 'Daily' : buckets.unit === 'month' ? 'Monthly' : 'Yearly'} totals · date filters above
                </p>
              </div>
            </div>
            <TrendChart
              key={`${period}:${from}:${to}`}
              labels={buckets.keys.map(buckets.label)}
              height={220}
              series={[
                { name: 'Collections', color: '#f4b942', values: collectedByBucket },
                { name: 'Approved expenses', color: '#67d6bb', values: spentByBucket },
                { name: 'Job-order sales', color: '#8faeff', values: salesByBucket },
              ]}
            />
          </section>
        )}

        <section className="dashboard-featured">
          {featuredKpis.map((item) => (
            <article className={`dashboard-stat tone-${item.tone}`} key={item.label}>
              <div className="dashboard-stat-top">
                <span className="dashboard-stat-icon">{item.icon}</span>
                <span className="dashboard-stat-note">{item.note}</span>
              </div>
              <div className="dashboard-stat-label">{item.label}</div>
              <div className="dashboard-stat-value">{item.value}</div>
              {item.trend
                ? <Sparkline values={item.trend} color={item.tone === 'cyan' ? '#67d6bb' : '#a990ff'} />
                : <div className="dashboard-stat-rule" />}
            </article>
          ))}
        </section>
      </div>

      <div className="dashboard-lower">
        <section className="card dashboard-status-card">
          <div className="dashboard-section-heading">
            <div>
              <h2>Open job orders by status</h2>
              <p className="muted">Current workload breakdown</p>
            </div>
          </div>
          <div className="dashboard-status-layout">
            <DonutChart rows={statusCounts} />
            {statusCounts.length
              ? <HBars rows={statusCounts.map((r) => ({ label: r.label, value: r.value, note: String(r.value) }))} />
              : <p className="muted">No open job orders.</p>}
          </div>
        </section>

        <section className="card dashboard-quick-card">
          <div className="dashboard-section-heading">
            <div>
              <h2>Operations overview</h2>
              <p className="muted">Items that may need attention</p>
            </div>
            {sells && <Link href="/reports" className="dashboard-report-link">View reports</Link>}
          </div>
          <div className="dashboard-quick-grid">
            {quickStats.map((item) => (
              item.href ? (
                <Link className={`dashboard-quick-stat tone-${item.tone}`} href={item.href} key={item.label}>
                  <span className="dashboard-quick-dot" />
                  <span className="dashboard-quick-label">{item.label}</span>
                  <strong>{item.value}</strong>
                </Link>
              ) : (
                <div className={`dashboard-quick-stat tone-${item.tone}`} key={item.label}>
                  <span className="dashboard-quick-dot" />
                  <span className="dashboard-quick-label">{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              )
            ))}
          </div>
        </section>
      </div>
      <p className="muted dashboard-footnote">
        Figures use recorded payments, approved expenses and job orders for your branch. Collections use payment date; sales and estimated profit use order date. Profit estimates include only orders with saved production costing; estimated net profit subtracts approved expenses in the selected period.
      </p>
    </div>
  );
}
