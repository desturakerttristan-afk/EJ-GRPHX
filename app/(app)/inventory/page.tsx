import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { dateTimeFmt, peso, STOCK_ROLES, stockQty, wholeQty } from '@/lib/format';
import SubmitButton from '@/app/SubmitButton';
import { setItemActive } from './actions';

const FILTERS = [
  { key: 'all', label: 'All items' },
  { key: 'low', label: 'Low stock' },
  { key: 'out', label: 'Out of stock' },
  { key: 'inactive', label: 'Retired' },
] as const;
type InventoryFilter = (typeof FILTERS)[number]['key'];

export default async function Inventory({ searchParams }: { searchParams: Promise<{ f?: string; q?: string; error?: string; ok?: string }> }) {
  const { f = 'all', q, error, ok } = await searchParams;
  const profile = await getProfile();
  const canEdit = STOCK_ROLES.includes(profile.role);
  const isOwner = profile.role === 'owner';

  const supabase = await createClient();
  let query = supabase
    .from('inventory_items')
    .select('id, name, category, unit, stock_qty, reorder_level, unit_cost, active, branches(name)')
    .eq('active', f !== 'inactive')
    .order('name')
    .limit(500);
  const term = (q || '').replace(/[,()%*]/g, ' ').trim();
  if (term) query = query.ilike('name', `%${term}%`);
  let countQuery = supabase
    .from('inventory_items')
    .select('active, stock_qty, reorder_level')
    .order('name')
    .limit(500);
  if (term) countQuery = countQuery.ilike('name', `%${term}%`);
  const [itemsResult, movesResult, countResult] = await Promise.all([
    query,
    supabase
      .from('inventory_moves')
      .select('id, item_id, kind, qty_change, reason, created_at, inventory_items(name, unit), job_orders(jo_number), profiles(full_name)')
      .order('created_at', { ascending: false })
      .limit(12),
    countQuery,
  ]);
  const { data, error: itemsError } = itemsResult;
  const { data: moves, error: movesError } = movesResult;
  const { data: statusItems, error: countsError } = countResult;

  const isLow = (i: any) => Number(i.stock_qty) > 0 && Number(i.reorder_level) > 0 && Number(i.stock_qty) <= Number(i.reorder_level);
  const isOut = (i: any) => Number(i.stock_qty) === 0;
  const countableItems = statusItems || [];
  const counts: Record<InventoryFilter, number> = {
    all: countableItems.filter((i) => i.active).length,
    low: countableItems.filter((i) => i.active && isLow(i)).length,
    out: countableItems.filter((i) => i.active && isOut(i)).length,
    inactive: countableItems.filter((i) => !i.active).length,
  };
  let items = data || [];
  if (f === 'low') items = items.filter(isLow);
  if (f === 'out') items = items.filter(isOut);
  const stockValue = items.reduce((t: number, i: any) => t + Number(i.stock_qty) * Number(i.unit_cost), 0);

  return (
    <>
      <div className="inventory-heading">
        <div>
          <h1>Inventory</h1>
          <p className="muted">{canEdit ? 'View and manage stock items.' : 'View stock levels and recent movements.'}</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}
      {itemsError && <div className="error">Could not load inventory: {itemsError.message}</div>}
      {countsError && <div className="error">Could not load inventory counts: {countsError.message}</div>}
      <form className="row" method="get">
        <input type="hidden" name="f" value={f} />
        <div className="grow"><input name="q" defaultValue={q || ''} placeholder="Search item name" /></div>
        <button className="btn secondary" type="submit">Search</button>
      </form>
      <div className="row chips">
        {FILTERS.map(({ key, label }) => (
          <Link key={key} className={f === key ? 'on' : ''} href={`/inventory?f=${key}${term ? `&q=${encodeURIComponent(term)}` : ''}`}>
            {label}<span className="chip-count">{counts[key]}</span>
          </Link>
        ))}
      </div>
      {canEdit && <p className="muted inventory-help">Retired items keep their movement history. Restore them from the Retired filter.</p>}

      <div className="card">
        <table>
          <thead>
          <tr><th>Item</th>{isOwner && <th>Branch</th>}<th>Category</th><th className="num">On hand</th><th className="num">Reorder at</th>{canEdit && <th className="num">Unit cost</th>}<th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {items.map((i: any) => (
              <tr key={i.id}>
              <td>{i.name}</td>
                {isOwner && <td>{i.branches?.name}</td>}
                <td>{i.category}</td>
                <td className="num">{stockQty(i.stock_qty)} {i.unit}</td>
                <td className="num">{Number(i.reorder_level) ? wholeQty(i.reorder_level) : '—'}</td>
                {canEdit && <td className="num">{peso(i.unit_cost)}</td>}
                <td>
                {!i.active ? <span className="badge">Retired</span>
                  : Number(i.stock_qty) === 0 ? <span className="badge Rejected">Out of stock</span>
                    : isLow(i) ? <span className="badge Low">Low stock</span>
                    : <span className="badge Approved">OK</span>}
                </td>
              <td className="inventory-actions">
                <div className="inventory-action-group">
                  <Link className="btn small secondary" href={`/inventory/${i.id}`}>View</Link>
                  {canEdit && (
                    <>
                      <Link className="btn small secondary" href={`/inventory/${i.id}#item-details`}>Edit</Link>
                      <form action={setItemActive}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="active" value={i.active ? 'false' : 'true'} />
                        <SubmitButton
                          className={`btn small ${i.active ? 'danger' : 'secondary'}`}
                          pendingText={i.active ? 'Removing…' : 'Restoring…'}
                          title={i.active ? 'Remove from active stock but preserve its stock history' : 'Restore this item to active stock'}
                        >
                          {i.active ? 'Delete' : 'Restore'}
                        </SubmitButton>
                      </form>
                    </>
                  )}
                </div>
              </td>
              </tr>
            ))}
          {!items.length && <tr><td colSpan={6 + Number(isOwner) + Number(canEdit)} className="muted">No items found.</td></tr>}
          </tbody>
        </table>
        {canEdit && <p className="muted">Value of the items shown, at unit cost: {peso(stockValue)}</p>}
      </div>

      {movesError && <div className="error">Could not load recent stock movements: {movesError.message}</div>}
      <div className="card inventory-movements">
        <div className="inventory-section-heading">
          <div>
            <h2>Recent stock movements</h2>
          </div>
        </div>
        <table>
          <thead><tr><th>When</th><th>Item</th><th>Movement</th><th className="num">Change</th><th>Reason / Job Order</th><th>Recorded by</th></tr></thead>
          <tbody>
            {(moves || []).map((move: any) => (
              <tr key={move.id}>
                <td>{dateTimeFmt(move.created_at)}</td>
                <td><Link href={`/inventory/${move.item_id}`}>{move.inventory_items?.name || '—'}</Link></td>
                <td>{move.kind}</td>
                <td className={`num ${Number(move.qty_change) < 0 ? 'neg' : 'pos'}`}>
                  {Number(move.qty_change) > 0 ? '+' : ''}{stockQty(move.qty_change)} {move.inventory_items?.unit || ''}
                </td>
                <td>{[move.reason, move.job_orders?.jo_number].filter(Boolean).join(' · ') || '—'}</td>
                <td>{move.profiles?.full_name || '—'}</td>
              </tr>
            ))}
            {!movesError && !moves?.length && <tr><td colSpan={6} className="muted">No stock movements have been recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {!canEdit && <p className="muted">View only. Admin, manager, and inventory roles can record movements.</p>}
    </>
  );
}
