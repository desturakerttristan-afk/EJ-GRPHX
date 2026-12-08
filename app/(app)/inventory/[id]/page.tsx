import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso, dateTimeFmt, STOCK_KINDS, STOCK_ROLES, stockQty, wholeQty } from '@/lib/format';
import { updateItem, recordMove } from '../actions';
import SubmitButton from '@/app/SubmitButton';

export default async function InventoryItem({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);
  const canEdit = STOCK_ROLES.includes(profile.role);

  const [{ data: item, error: itemError }, { data: moves, error: movesError }] = await Promise.all([
    supabase.from('inventory_items').select('*').eq('id', id).maybeSingle(),
    supabase
      .from('inventory_moves')
      .select('kind, qty_change, reason, created_at, profiles(full_name), job_orders(jo_number)')
      .eq('item_id', id)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  if (itemError) throw new Error(`Could not load inventory item: ${itemError.message}`);
  if (!item) notFound();
  if (movesError) throw new Error(`Could not load inventory movements: ${movesError.message}`);

  const stock = Number(item.stock_qty);
  const low = Number(item.reorder_level) > 0 && stock <= Number(item.reorder_level);

  return (
    <>
      <div className="row">
        <h1 className="grow">{item.name}</h1>
        {!item.active && <span className="badge">Retired</span>}
        {stock === 0 ? <span className="badge Rejected">Out of stock</span> : low ? <span className="badge Low">Low stock</span> : null}
        <Link className="btn secondary" href="/inventory">All items</Link>
      </div>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}

      <div className="grid">
        <div className="card kpi"><div className="label">On hand</div><div className="value">{stockQty(stock)} {item.unit}</div></div>
        <div className="card kpi"><div className="label">Reorder at</div><div className="value">{Number(item.reorder_level) ? wholeQty(item.reorder_level) : '—'}</div></div>
        {canEdit && <div className="card kpi"><div className="label">Stock value</div><div className="value">{peso(stock * Number(item.unit_cost))}</div></div>}
      </div>

      {canEdit && (
        <div className="two">
          <div className="card">
            <h2>Record stock movement</h2>
            <form action={recordMove}>
              <input type="hidden" name="id" value={id} />
              <div className="form-grid">
                <div><label>Type</label><select name="kind">{STOCK_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
                <div><label>Quantity ({item.unit})</label><input name="qty" type="number" min="0.0001" max="99999999.9999" step="0.0001" required /></div>
                <div>
                  <label>Adjustment direction</label>
                  <select name="direction"><option value="increase">Increase</option><option value="decrease">Decrease</option></select>
                </div>
                <div><label>Job Order no. (optional)</label><input name="jo_number" placeholder="JO-2026-00001" /></div>
                <div className="span-all"><label>Reason / note (required for Adjustment)</label><input name="reason" placeholder="Supplier delivery, used for jersey order, recount…" /></div>
              </div>
              <p className="muted">Fractions are supported up to 4 decimal places. For adjustments, In adds stock and Out removes it.</p>
              <p><SubmitButton pendingText="Saving movement…">Save movement</SubmitButton></p>
            </form>
          </div>

          <div className="card" id="item-details">
            <h2>Item details</h2>
            <form action={updateItem}>
              <input type="hidden" name="id" value={id} />
              <div className="form-grid">
                <div><label>Name</label><input name="name" defaultValue={item.name} required /></div>
                <div><label>Category</label><input name="category" defaultValue={item.category} /></div>
                <div><label>Unit</label><input name="unit" defaultValue={item.unit} /></div>
                <div><label>Reorder when stock reaches</label><input name="reorder_level" type="number" min="0" step="1" defaultValue={Math.round(Number(item.reorder_level))} /></div>
                <div><label>Unit cost (PHP)</label><input name="unit_cost" type="number" min="0" step="0.01" defaultValue={Number(item.unit_cost)} /></div>
                <div style={{ alignSelf: 'end' }}><label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="active" defaultChecked={item.active} style={{ width: 'auto' }} /> Active</label></div>
              </div>
              <p><SubmitButton className="btn secondary" pendingText="Saving details…">Save details</SubmitButton></p>
            </form>
            <p className="muted">On-hand quantity updates from stock movements.</p>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Movement history</h2>
        <table>
          <thead><tr><th>When</th><th>Type</th><th className="num">Change</th><th>Reason</th><th>Job Order</th><th>By</th></tr></thead>
          <tbody>
            {(moves || []).map((m: any, i) => (
              <tr key={i}>
                <td>{dateTimeFmt(m.created_at)}</td>
                <td>{m.kind}</td>
                <td className={`num ${Number(m.qty_change) < 0 ? 'neg' : 'pos'}`}>{Number(m.qty_change) > 0 ? '+' : ''}{stockQty(m.qty_change)}</td>
                <td>{m.reason || ''}</td>
                <td>{m.job_orders?.jo_number || ''}</td>
                <td>{m.profiles?.full_name || '—'}</td>
              </tr>
            ))}
            {!moves?.length && <tr><td colSpan={6} className="muted">No movements yet.</td></tr>}
          </tbody>
        </table>
        <p className="muted">Movements are permanent. Correct them with an Adjustment and a reason.</p>
      </div>
    </>
  );
}
