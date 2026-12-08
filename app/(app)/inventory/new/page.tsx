import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/auth';
import { STOCK_ROLES } from '@/lib/format';
import SubmitButton from '@/app/SubmitButton';
import { addItem } from '../actions';

const CATEGORY_HINTS = ['Fabric', 'Sublimation Paper', 'Ink', 'Thread', 'Accessories', 'Packaging', 'Other'];

export default async function NewInventoryItem({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const profile = await getProfile();
  if (!STOCK_ROLES.includes(profile.role)) redirect('/inventory');

  return (
    <>
      <div className="inventory-heading">
        <div>
          <h1>Add inventory item</h1>
          <p className="muted">Create a catalog item and record its opening balance.</p>
        </div>
        <Link className="btn secondary" href="/inventory">Back to stock</Link>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card inventory-form-card">
        <h2>Item details</h2>
        <form action={addItem}>
          <div className="form-grid">
            <div><label>Item name</label><input name="name" required /></div>
            <div>
              <label>Category</label>
              <input name="category" list="cat-hints" placeholder="Fabric, Ink, Thread…" />
              <datalist id="cat-hints">{CATEGORY_HINTS.map((category) => <option key={category} value={category} />)}</datalist>
            </div>
            <div><label>Unit</label><input name="unit" defaultValue="pcs" placeholder="pcs, rolls, meters, bottles" /></div>
            <div><label>Opening stock</label><input name="opening" type="number" min="0" max="99999999.9999" step="0.0001" defaultValue="0" /></div>
            <div><label>Reorder when stock reaches</label><input name="reorder_level" type="number" min="0" step="1" defaultValue="0" /></div>
            <div><label>Unit cost (PHP)</label><input name="unit_cost" type="number" min="0" step="0.01" defaultValue="0" /></div>
          </div>
          <p className="muted inventory-form-hint">Opening quantity is logged as Stock In. Fractions are supported up to 4 decimal places.</p>
          <SubmitButton pendingText="Adding item…">Add item</SubmitButton>
        </form>
      </div>
    </>
  );
}
